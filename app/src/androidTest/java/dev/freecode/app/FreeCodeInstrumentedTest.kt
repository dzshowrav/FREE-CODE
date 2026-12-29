package dev.freecode.app

import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import com.termux.shared.termux.TermuxConstants
import dev.freecode.app.core.BootstrapManager
import dev.freecode.app.security.ApiKeyVault
import dev.freecode.app.ui.MainActivity
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
class FreeCodeInstrumentedTest {

    /**
     * Minimal loopback OpenAI Chat Completions SSE server driving real opencode tool calls:
     *  - "STEP_DESTRUCTIVE": emits a `shell` tool call for `rm -rf /tmp/opencode-perm-test-target`
     *  - "STEP_EDIT": emits an `edit` tool call patching `demo.txt`
     *  - "tool" role turn: returns streamed assistant prose
     */
    private class MockOpenAIServer : AutoCloseable {
        private val serverSocket = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
        private val running = AtomicBoolean(true)
        private val pool = Executors.newCachedThreadPool()
        private val turnCounter = AtomicInteger(0)

        val port: Int get() = serverSocket.localPort

        fun start() {
            pool.execute {
                while (running.get()) {
                    try {
                        val sock = serverSocket.accept()
                        pool.execute { handleClient(sock) }
                    } catch (_: Throwable) {
                        if (!running.get()) break
                    }
                }
            }
        }

        private fun handleClient(socket: Socket) {
            socket.use { sock ->
                sock.soTimeout = 30_000
                val input = BufferedInputStream(sock.getInputStream())
                val headerBytes = ByteArrayOutputStream()
                var prev3 = 0
                var prev2 = 0
                var prev1 = 0
                while (true) {
                    val b = input.read()
                    if (b == -1) return
                    headerBytes.write(b)
                    if (prev3 == '\r'.code && prev2 == '\n'.code && prev1 == '\r'.code && b == '\n'.code) {
                        break
                    }
                    prev3 = prev2
                    prev2 = prev1
                    prev1 = b
                }

                val headerText = headerBytes.toString("UTF-8")
                val lines = headerText.split("\r\n")
                var contentLength = 0
                var isChunked = false
                for (line in lines.drop(1)) {
                    val colon = line.indexOf(':')
                    if (colon <= 0) continue
                    val name = line.substring(0, colon).trim().lowercase()
                    val value = line.substring(colon + 1).trim()
                    if (name == "content-length") contentLength = value.toIntOrNull() ?: 0
                    if (name == "transfer-encoding" && value.lowercase().contains("chunked")) isChunked = true
                }

                val bodyBytes = if (isChunked) {
                    readChunkedBody(input)
                } else {
                    val buf = ByteArray(contentLength)
                    var read = 0
                    while (read < contentLength) {
                        val r = input.read(buf, read, contentLength - read)
                        if (r <= 0) break
                        read += r
                    }
                    buf
                }

                val reqJson = JSONObject(String(bodyBytes, Charsets.UTF_8))
                val msgs = reqJson.optJSONArray("messages") ?: JSONArray()
                val lastMsg = if (msgs.length() > 0) msgs.getJSONObject(msgs.length() - 1) else JSONObject()
                val lastRole = lastMsg.optString("role", "")
                var lastUserText = ""
                for (i in 0 until msgs.length()) {
                    val m = msgs.getJSONObject(i)
                    if (m.optString("role") == "user") {
                        lastUserText = m.opt("content")?.toString() ?: ""
                    }
                }
                val turn = turnCounter.incrementAndGet()
                val callId = "call_e2e_$turn"

                val sseChunks = mutableListOf<JSONObject>()
                if (lastRole == "tool") {
                    sseChunks += deltaChunk("chatcmpl-$turn", role = "assistant", content = "")
                    for (word in listOf("Tool", "execution", "completed", "cleanly", "(turn", "$turn).")) {
                        sseChunks += deltaChunk("chatcmpl-$turn", content = "$word ")
                    }
                    sseChunks += finishChunk("chatcmpl-$turn", "stop")
                } else if (lastUserText.contains("STEP_DESTRUCTIVE")) {
                    sseChunks += toolCallChunk("chatcmpl-$turn", callId, "shell", "{\"command\":\"rm -rf /tmp/opencode-perm-test-target\"}")
                    sseChunks += finishChunk("chatcmpl-$turn", "tool_calls")
                } else if (lastUserText.contains("STEP_EDIT")) {
                    sseChunks += toolCallChunk("chatcmpl-$turn", callId, "edit", "{\"path\":\"demo.txt\",\"oldString\":\"hello world\",\"newString\":\"hello free-code\"}")
                    sseChunks += finishChunk("chatcmpl-$turn", "tool_calls")
                } else {
                    sseChunks += deltaChunk("chatcmpl-$turn", role = "assistant", content = "FREE-CODE verified reply (turn $turn).")
                    sseChunks += finishChunk("chatcmpl-$turn", "stop")
                }

                val out = sock.getOutputStream()
                val respHeader = (
                    "HTTP/1.1 200 OK\r\n" +
                        "Content-Type: text/event-stream; charset=utf-8\r\n" +
                        "Cache-Control: no-cache\r\n" +
                        "Connection: close\r\n\r\n"
                    ).toByteArray(Charsets.UTF_8)
                out.write(respHeader)
                for (chunk in sseChunks) {
                    out.write("data: ${chunk}\n\n".toByteArray(Charsets.UTF_8))
                }
                out.write("data: [DONE]\n\n".toByteArray(Charsets.UTF_8))
                out.flush()
            }
        }

        private fun readChunkedBody(input: BufferedInputStream): ByteArray {
            val out = ByteArrayOutputStream()
            while (true) {
                val sizeLine = StringBuilder()
                while (true) {
                    val b = input.read()
                    if (b == -1 || b == '\n'.code) break
                    if (b != '\r'.code) sizeLine.append(b.toChar())
                }
                val chunkSize = sizeLine.toString().trim().substringBefore(';').toIntOrNull(16) ?: 0
                if (chunkSize == 0) break
                val buf = ByteArray(chunkSize)
                var read = 0
                while (read < chunkSize) {
                    val r = input.read(buf, read, chunkSize - read)
                    if (r <= 0) break
                    read += r
                }
                out.write(buf, 0, read)
                input.read() // \r
                input.read() // \n
            }
            return out.toByteArray()
        }

        private fun deltaChunk(id: String, role: String? = null, content: String? = null): JSONObject {
            val delta = JSONObject()
            if (role != null) delta.put("role", role)
            if (content != null) delta.put("content", content)
            val choice = JSONObject().put("index", 0).put("delta", delta).put("finish_reason", JSONObject.NULL)
            return JSONObject().put("id", id).put("object", "chat.completion.chunk").put("choices", JSONArray().put(choice))
        }

        private fun toolCallChunk(id: String, callId: String, fnName: String, argsJson: String): JSONObject {
            val fn = JSONObject().put("name", fnName).put("arguments", argsJson)
            val tc = JSONObject().put("index", 0).put("id", callId).put("type", "function").put("function", fn)
            val delta = JSONObject().put("role", "assistant").put("tool_calls", JSONArray().put(tc))
            val choice = JSONObject().put("index", 0).put("delta", delta).put("finish_reason", JSONObject.NULL)
            return JSONObject().put("id", id).put("object", "chat.completion.chunk").put("choices", JSONArray().put(choice))
        }

        private fun finishChunk(id: String, reason: String): JSONObject {
            val choice = JSONObject().put("index", 0).put("delta", JSONObject()).put("finish_reason", reason)
            val usage = JSONObject().put("prompt_tokens", 32).put("completion_tokens", 14).put("total_tokens", 46)
            return JSONObject().put("id", id).put("object", "chat.completion.chunk")
                .put("choices", JSONArray().put(choice))
                .put("usage", usage)
        }

        override fun close() {
            running.set(false)
            runCatching { serverSocket.close() }
            pool.shutdownNow()
        }
    }

    @Test(timeout = 600_000L)
    fun fullEndToEndBootstrapAgentPermissionDiffRelaunchAndDomAudit() {
        val appContext = InstrumentationRegistry.getInstrumentation().targetContext
        val vault = ApiKeyVault(appContext)
        val canarySecret = "sk-ant-canary-never-leak-to-logcat-9942"
        vault.saveProviderKey("anthropic", canarySecret)

        val mockServer = MockOpenAIServer()
        mockServer.start()

        // Pre-seed XDG opencode config + sample workspace file before first boot so opencode serves Mock Local Provider
        val homeDir = File(TermuxConstants.TERMUX_HOME_DIR_PATH)
        val opencodeConfigDir = File(homeDir, ".config/opencode").apply { mkdirs() }
        val workspaceDir = BootstrapManager(appContext).workspaceDir.apply { mkdirs() }
        File(workspaceDir, "demo.txt").writeText("line 1\nhello world\nline 3\n")
        File(opencodeConfigDir, "opencode.json").writeText(
            JSONObject().apply {
                put("model", "mock/mock-coder")
                put("providers", JSONObject().apply {
                    put("mock", JSONObject().apply {
                        put("name", "Mock Local Provider")
                        put("package", "@opencode/ai/providers/openai-compatible")
                        put("settings", JSONObject().apply {
                            put("baseURL", "http://127.0.0.1:${mockServer.port}/v1")
                            put("apiKey", "mock-key")
                        })
                        put("models", JSONObject().apply {
                            put("mock-coder", JSONObject().apply {
                                put("name", "Mock Coder")
                                put("capabilities", JSONObject().apply {
                                    put("tools", true)
                                    put("input", JSONArray().put("text"))
                                    put("output", JSONArray().put("text"))
                                })
                            })
                        })
                    })
                })
            }.toString(2)
        )

        var scenario = ActivityScenario.launch(MainActivity::class.java)
        try {
            // 1. Wait up to 240s for first-run bootstrap (Termux prefix + nodejs/proot deb install) + opencode serve SSE ready
            val bootReady = waitForJsCondition(scenario, 240_000L) {
                """
                (function() {
                  var boot = window.FreeCodeNative ? JSON.parse(window.FreeCodeNative.getBootstrapState()) : { ready: false };
                  var svc = window.FreeCodeNative ? JSON.parse(window.FreeCodeNative.getServiceStatus()) : { status: 'missing' };
                  var logs = window.FreeCodeNative ? JSON.parse(window.FreeCodeNative.getRecentLogs()).slice(-12) : [];
                  var prompt = document.querySelector('textarea[aria-label="Message prompt"]');
                  var bodyTxt = document.body.innerText || '';
                  // next8.md: fresh installs open WorkspaceWelcomeScreen after splash — enter the default workspace card
                  var enteredWelcome = false;
                  if (boot.ready && !prompt && bodyTxt.indexOf('Open Folder') !== -1 && bodyTxt.indexOf('Workspaces') !== -1) {
                    var btns = Array.prototype.slice.call(document.querySelectorAll('button'));
                    var wsBtn = btns.find(function(b) {
                      var t = (b.innerText || '').trim();
                      return t.indexOf('workspace') !== -1 && t.indexOf('Open Folder') === -1 && t.indexOf('Clone Repository') === -1;
                    });
                    if (wsBtn) {
                      wsBtn.click();
                      enteredWelcome = true;
                    }
                  }
                  var connected = bodyTxt.indexOf('Connected') !== -1;
                  var splashVisible = Boolean(document.querySelector('.fc-launch-splash'));
                  return JSON.stringify({
                    ok: Boolean(boot.ready && prompt && connected && !splashVisible),
                    enteredWelcome: enteredWelcome,
                    step: boot.step,
                    msg: boot.message,
                    err: boot.error,
                    svcStatus: svc.status,
                    svcDetail: svc.detail,
                    hasPrompt: Boolean(prompt),
                    connected: connected,
                    splashVisible: splashVisible,
                    logs: logs,
                    bodyHead: bodyTxt.slice(0, 400)
                  });
                })()
                """.trimIndent()
            }
            assertTrue("Bootstrap + opencode SSE did not become ready in time: $bootReady", bootReady.optBoolean("ok"))

            // Ensure mock/mock-coder is actually active in the composer (the anthropic canary key can cause UI fallback to claude-opus/sonnet)
            val modelSelected = waitForJsCondition(scenario, 15_000L) {
                """
                (function() {
                  var buttons = Array.from(document.querySelectorAll('button'));
                  var modelDialog = document.querySelector('[role="dialog"]');
                  if (modelDialog) {
                    var mockOpt = Array.from(modelDialog.querySelectorAll('button')).find(function(b) {
                      var t = (b.innerText || '');
                      return b.offsetParent !== null && (t.indexOf('Mock Coder') !== -1 || t.indexOf('mock/mock-coder') !== -1);
                    });
                    if (mockOpt) {
                      mockOpt.click();
                      return JSON.stringify({ ok: true, selected: 'mock/mock-coder' });
                    }
                    return JSON.stringify({ ok: false, dialogOpen: true });
                  }
                  var composerMock = buttons.find(function(b) {
                    var t = (b.innerText || '');
                    return b.offsetParent !== null && (t.indexOf('mock/mock-coder') !== -1 || t.indexOf('Mock Coder') !== -1);
                  });
                  if (composerMock) {
                    return JSON.stringify({ ok: true, already: true });
                  }
                  var pickerBtn = buttons.find(function(b) {
                    var t = (b.innerText || '');
                    return b.offsetParent !== null && (t.indexOf('anthropic/') !== -1 || t.indexOf('claude-') !== -1);
                  });
                  if (pickerBtn && !window.__fcOpenedModelPicker) {
                    window.__fcOpenedModelPicker = true;
                    pickerBtn.click();
                    return JSON.stringify({ ok: false, openedPicker: true });
                  }
                  return JSON.stringify({ ok: false, waiting: true });
                })()
                """.trimIndent()
            }
            // Don't hard-fail if backend default is already mock/mock-coder; just close picker if left open
            if (!modelSelected.optBoolean("ok")) {
                evalJs(scenario, "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 'esc'")
            }

            // Audit DOM on initial Chat surface
            assertZeroNativeChrome(scenario, "initial-chat")

            // 1b. Attach a workspace file via custom AttachmentSheet (tests real PromptInput.FileAttachment uri schema)
            evalJs(
                scenario,
                """
                (function() {
                  var btn = document.querySelector('button[aria-label="Attach file"]');
                  if (btn) btn.click();
                  return btn ? 'opened' : 'missing';
                })()
                """.trimIndent()
            )
            // Phase 8: '+' opens compact context popover; tap 'Add file / folder' to open AttachmentSheet
            waitForJsCondition(scenario, 5_000L) {
                """
                (function() {
                  var items = Array.from(document.querySelectorAll('button[role="menuitem"]'));
                  var addItem = items.find(function(b) { return (b.innerText || '').indexOf('Add file / folder') !== -1; });
                  if (addItem) { addItem.click(); return JSON.stringify({ ok: true }); }
                  return JSON.stringify({ ok: false });
                })()
                """.trimIndent()
            }
            val attachSheetReady = waitForJsCondition(scenario, 10_000L) {
                """
                (function() {
                  var inp = document.querySelector('input[aria-label="Local file or folder path"]');
                  return JSON.stringify({ ok: Boolean(inp) });
                })()
                """.trimIndent()
            }
            assertTrue("AttachmentSheet did not open: $attachSheetReady", attachSheetReady.optBoolean("ok"))
            assertZeroNativeChrome(scenario, "attachment-sheet")
            evalJs(
                scenario,
                """
                (function() {
                  var inp = document.querySelector('input[aria-label="Local file or folder path"]');
                  var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                  setter.call(inp, 'demo.txt');
                  inp.dispatchEvent(new Event('input', { bubbles: true }));
                  var btns = Array.from(document.querySelectorAll('button'));
                  var attachBtn = btns.find(function(b) { return (b.innerText || '').trim() === 'Attach'; });
                  if (attachBtn) attachBtn.click();
                  return attachBtn ? 'attached' : 'missing';
                })()
                """.trimIndent()
            )
            sendPromptViaComposer(scenario, "Summarize attached demo.txt")
            val attachTurnDone = waitForJsCondition(scenario, 120_000L) {
                """
                (function() {
                  var txt = document.body.innerText || '';
                  return JSON.stringify({
                    ok: txt.indexOf('FREE-CODE verified reply') !== -1 && txt.indexOf('Missing key') === -1,
                    bodyTail: txt.slice(-400)
                  });
                })()
                """.trimIndent()
            }
            assertTrue("Attachment prompt failed: $attachTurnDone", attachTurnDone.optBoolean("ok"))

            // 2. Trigger bash tool call with destructive rm command -> verify non-blocking ComposerActionDock surfaces
            sendPromptViaComposer(scenario, "STEP_DESTRUCTIVE clean temp")

            val permShown = waitForJsCondition(scenario, 60_000L) {
                """
                (function() {
                  var dock = document.querySelector('[role="region"][aria-label="Execution approval"]');
                  var txt = dock ? (dock.innerText || '') : '';
                  var bodyTail = (document.body.innerText || '').slice(-400);
                  var logs = window.FreeCodeNative ? JSON.parse(window.FreeCodeNative.getRecentLogs()).slice(-8) : [];
                  return JSON.stringify({ ok: Boolean(dock && txt.indexOf('rm -rf /tmp/opencode-perm-test-target') !== -1), txt: txt, bodyTail: bodyTail, logs: logs });
                })()
                """.trimIndent()
            }
            assertTrue("ComposerActionDock approval did not surface for bash rm command: $permShown", permShown.optBoolean("ok"))
            assertZeroNativeChrome(scenario, "permission-dock")

            // Approve the permission once via ComposerActionDock Allow button
            val approveRes = evalJs(
                scenario,
                """
                (function() {
                  var btns = Array.from(document.querySelectorAll('[role="region"][aria-label="Execution approval"] button'));
                  var approve = btns.find(function(b) { return (b.innerText || '').trim() === 'Allow'; });
                  if (approve) approve.click();
                  return approve ? 'clicked' : 'missing';
                })()
                """.trimIndent()
            )
            assertTrue("Allow button missing in ComposerActionDock: $approveRes", approveRes == "clicked")

            val turn1Done = waitForJsCondition(scenario, 60_000L) {
                """
                (function() {
                  var txt = document.body.innerText || '';
                  var hasDock = Boolean(document.querySelector('[role="region"][aria-label="Execution approval"]'));
                  var logs = window.FreeCodeNative ? JSON.parse(window.FreeCodeNative.getRecentLogs()).slice(-10) : [];
                  return JSON.stringify({
                    ok: txt.indexOf('Tool execution completed cleanly') !== -1,
                    hasDock: hasDock,
                    bodyTail: txt.slice(-500),
                    logs: logs
                  });
                })()
                """.trimIndent()
            }
            assertTrue("Streamed response did not finish after permission approval: $turn1Done", turn1Done.optBoolean("ok"))

            // 3. Trigger file-edit tool call -> approve strict Ask-mode edit in ComposerActionDock -> verify diff view
            sendPromptViaComposer(scenario, "STEP_EDIT update demo.txt")

            val turn2Done = waitForJsCondition(scenario, 120_000L) {
                """
                (function() {
                  var dock = document.querySelector('[role="region"][aria-label="Execution approval"]');
                  if (dock) {
                    var btns = Array.from(dock.querySelectorAll('button'));
                    var allowBtn = btns.find(function(b) { return (b.innerText || '').trim() === 'Allow' && !b.disabled; });
                    var now = Date.now();
                    if (allowBtn && (!window.__fcLastEditAllowAt || now - window.__fcLastEditAllowAt > 4000)) {
                      window.__fcLastEditAllowAt = now;
                      allowBtn.click();
                    }
                  }
                  var txt = document.body.innerText || '';
                  var matches = txt.match(/Tool execution completed cleanly/g) || [];
                  return JSON.stringify({ ok: matches.length >= 2, count: matches.length, bodyTail: txt.slice(-500) });
                })()
                """.trimIndent()
            }
            assertTrue("Second streamed turn after edit tool did not finish: $turn2Done", turn2Done.optBoolean("ok"))

            // Open Files & Diffs via sidebar Activity Rail (header icon was moved to Token/Context HUD)
            evalJs(
                scenario,
                """
                (function() {
                  var menuBtn = document.querySelector('button[aria-label="Open sessions"]');
                  if (menuBtn && menuBtn.offsetParent !== null) {
                    menuBtn.click();
                  }
                  return menuBtn ? 'menu-opened' : 'rail-visible';
                })()
                """.trimIndent()
            )
            waitForJsCondition(scenario, 10_000L) {
                """
                (function() {
                  var filesBtn = document.querySelector('button[aria-label="Files"]');
                  if (filesBtn && filesBtn.offsetParent !== null) {
                    filesBtn.click();
                    return JSON.stringify({ ok: true });
                  }
                  return JSON.stringify({ ok: false });
                })()
                """.trimIndent()
            }
            waitForJsCondition(scenario, 10_000L) {
                """
                (function() {
                  var btns = Array.from(document.querySelectorAll('button'));
                  var openFilesBtn = btns.find(function(b) {
                    return b.offsetParent !== null && (b.innerText || '').indexOf('Files & Diffs') !== -1;
                  });
                  if (openFilesBtn) {
                    openFilesBtn.click();
                    return JSON.stringify({ ok: true });
                  }
                  return JSON.stringify({ ok: false });
                })()
                """.trimIndent()
            }

            val diffShown = waitForJsCondition(scenario, 15_000L) {
                """
                (function() {
                  var txt = document.body.innerText || '';
                  if (txt.indexOf('demo.txt') !== -1 && txt.indexOf('hello free-code') !== -1) {
                    return JSON.stringify({ ok: true });
                  }
                  var btns = Array.from(document.querySelectorAll('button'));
                  var diffsTab = btns.find(function(b) {
                    return b.offsetParent !== null && /^Diffs\s*\(\d+\)/.test((b.innerText || '').trim());
                  });
                  if (diffsTab) diffsTab.click();
                  return JSON.stringify({ ok: false });
                })()
                """.trimIndent()
            }
            assertTrue("Artifact panel did not display edited demo.txt diff: $diffShown", diffShown.optBoolean("ok"))
            assertZeroNativeChrome(scenario, "artifact-panel-diff")

            // 4. Open Settings screen via sidebar drawer (supports both phone drawer and tablet persistent rail)
            evalJs(
                scenario,
                """
                (function() {
                  var menuBtn = document.querySelector('button[aria-label="Open sessions"]');
                  if (menuBtn && menuBtn.offsetParent !== null) {
                    menuBtn.click();
                  }
                  return menuBtn ? 'menu-opened' : 'rail-visible';
                })()
                """.trimIndent()
            )
            val settingsBtnReady = waitForJsCondition(scenario, 10_000L) {
                """
                (function() {
                  var btns = Array.from(document.querySelectorAll('button'));
                  var settingsBtn = btns.find(function(b) {
                    if (b.offsetParent === null) return false;
                    var lbl = b.getAttribute('aria-label') || b.innerText || '';
                    return lbl.trim() === 'Settings';
                  });
                  if (settingsBtn) settingsBtn.click();
                  return JSON.stringify({ ok: Boolean(settingsBtn) });
                })()
                """.trimIndent()
            }
            assertTrue("Settings button not found in sidebar: $settingsBtnReady", settingsBtnReady.optBoolean("ok"))

            val settingsShown = waitForJsCondition(scenario, 10_000L) {
                """
                (function() {
                  var txt = document.body.innerText || '';
                  return JSON.stringify({ ok: txt.indexOf('Provider API Keys') !== -1 });
                })()
                """.trimIndent()
            }
            assertTrue("Settings screen did not open: $settingsShown", settingsShown.optBoolean("ok"))
            assertZeroNativeChrome(scenario, "settings-screen")

            // Verify Sync button works and shows feedback + live provider/model counts
            waitForJsCondition(scenario, 10_000L) {
                """
                (function() {
                  var btn = document.querySelector('button[aria-label="Refresh provider and daemon state"]');
                  if (btn && !btn.disabled) { btn.click(); return JSON.stringify({ ok: true }); }
                  return JSON.stringify({ ok: false, exists: Boolean(btn), disabled: Boolean(btn && btn.disabled) });
                })()
                """.trimIndent()
            }
            val syncShown = waitForJsCondition(scenario, 15_000L) {
                """
                (function() {
                  var txt = document.body.innerText || '';
                  var ok = txt.indexOf('Synced ') !== -1 || txt.indexOf('Syncing') !== -1 || txt.indexOf('integrations') !== -1;
                  return JSON.stringify({ ok: ok, head: txt.slice(0, 300) });
                })()
                """.trimIndent()
            }
            assertTrue("Settings Sync button did not surface feedback: $syncShown", syncShown.optBoolean("ok"))

            // 5. Kill & relaunch MainActivity and verify session messages resume cleanly
            scenario.close()
            scenario = ActivityScenario.launch(MainActivity::class.java)

            val resumed = waitForJsCondition(scenario, 45_000L) {
                """
                (function() {
                  var txt = document.body.innerText || '';
                  var hasPrompt = txt.indexOf('STEP_EDIT update demo.txt') !== -1;
                  var hasReply = txt.indexOf('Tool execution completed cleanly') !== -1;
                  var sid = '';
                  try { sid = localStorage.getItem('freecode:activeSessionId') || ''; } catch (e) {}
                  var logs = window.FreeCodeNative ? JSON.parse(window.FreeCodeNative.getRecentLogs()).slice(-8) : [];
                  return JSON.stringify({
                    ok: Boolean(hasPrompt && hasReply),
                    hasPrompt: hasPrompt,
                    hasReply: hasReply,
                    bodyLen: txt.length,
                    sid: sid,
                    tail: txt.slice(-300),
                    logs: logs
                  });
                })()
                """.trimIndent()
            }
            assertTrue("Session history did not resume after MainActivity kill/relaunch: $resumed", resumed.optBoolean("ok"))
            assertZeroNativeChrome(scenario, "relaunched-session")

            // 6. Verify logcat contains neither provider API key nor opencode server password
            val proc = Runtime.getRuntime().exec(arrayOf("logcat", "-d", "-t", "2000"))
            val logOutput = BufferedReader(InputStreamReader(proc.inputStream)).readText()
            proc.waitFor()
            assertFalse("Provider API key leaked to logcat!", logOutput.contains(canarySecret))
            assertFalse("Server password leaked to logcat!", logOutput.contains(vault.getOrCreateServerPassword()))
        } finally {
            vault.deleteProviderKey("anthropic")
            scenario.close()
            mockServer.close()
        }
    }

    private fun sendPromptViaComposer(scenario: ActivityScenario<MainActivity>, promptText: String) {
        evalJs(
            scenario,
            """
            (function() {
              var ta = document.querySelector('textarea[aria-label="Message prompt"]');
              var setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
              setter.call(ta, ${JSONObject.quote(promptText)});
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              return 'typed';
            })()
            """.trimIndent()
        )
        val clicked = waitForJsCondition(scenario, 5_000L) {
            """
            (function() {
              var btn = document.querySelector('button[aria-label="Send message"]');
              if (btn && !btn.disabled) {
                btn.click();
                return JSON.stringify({ ok: true });
              }
              return JSON.stringify({ ok: false });
            })()
            """.trimIndent()
        }
        assertTrue("Send button did not enable for prompt: $promptText", clicked.optBoolean("ok"))
    }

    private fun evalJs(
        @Suppress("UNUSED_PARAMETER") scenario: ActivityScenario<MainActivity>,
        script: String,
    ): String {
        val out = AtomicReference("")
        val latch = CountDownLatch(1)
        val mainHandler = Handler(Looper.getMainLooper())
        val posted = mainHandler.post {
            try {
                val resumed = ActivityLifecycleMonitorRegistry.getInstance()
                    .getActivitiesInStage(Stage.RESUMED)
                val activity = resumed.firstOrNull { it is MainActivity } as? MainActivity
                if (activity == null || activity.isFinishing || activity.isDestroyed) {
                    latch.countDown()
                    return@post
                }
                val webView: WebView = activity.webView
                webView.evaluateJavascript(script) { value ->
                    out.set(unescapeJsResult(value))
                    latch.countDown()
                }
            } catch (_: Throwable) {
                latch.countDown()
            }
        }
        if (!posted) return ""
        assertTrue("WebView JS evaluation timed out", latch.await(15, TimeUnit.SECONDS))
        return out.get()
    }

    private fun waitForJsCondition(
        scenario: ActivityScenario<MainActivity>,
        timeoutMs: Long,
        scriptBuilder: () -> String,
    ): JSONObject {
        val deadline = System.currentTimeMillis() + timeoutMs
        var last = JSONObject().put("ok", false)
        while (System.currentTimeMillis() < deadline) {
            val raw = evalJs(scenario, scriptBuilder())
            if (raw.startsWith("{")) {
                last = runCatching { JSONObject(raw) }.getOrDefault(last)
                if (last.optBoolean("ok")) return last
            }
            Thread.sleep(600)
        }
        return last
    }

    private fun assertZeroNativeChrome(scenario: ActivityScenario<MainActivity>, phase: String) {
        val raw = evalJs(
            scenario,
            """
            (function() {
              var bad = [];
              var selectors = [
                'select',
                'dialog',
                'datalist',
                'input[type="checkbox"]',
                'input[type="radio"]',
                'input[type="date"]',
                'input[type="time"]',
                'input[type="color"]',
                'input[type="range"]'
              ];
              selectors.forEach(function(sel) {
                var els = document.querySelectorAll(sel);
                if (els.length > 0) bad.push(sel + ':' + els.length);
              });
              var rootLen = (document.getElementById('root') || {innerHTML: ''}).innerHTML.length;
              return JSON.stringify({ rootLen: rootLen, bad: bad });
            })()
            """.trimIndent()
        )
        val obj = JSONObject(raw)
        assertTrue("[$phase] Expected rendered root content, got: $raw", obj.optInt("rootLen", 0) > 0)
        assertTrue("[$phase] Native stock HTML chrome leaked into DOM: $raw", obj.getJSONArray("bad").length() == 0)
    }

    private fun unescapeJsResult(raw: String?): String {
        if (raw == null || raw == "null") return ""
        return if (raw.startsWith("\"") && raw.endsWith("\"")) {
            JSONObject("{\"v\":$raw}").getString("v")
        } else {
            raw
        }
    }
}
