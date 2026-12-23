-keep class dev.freecode.app.bridge.FreeCodeBridge { *; }
-keepclassmembers class dev.freecode.app.bridge.FreeCodeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class dev.freecode.app.core.BootstrapNative { *; }
-keep class com.termux.terminal.JNI { *; }
-dontwarn com.termux.**
