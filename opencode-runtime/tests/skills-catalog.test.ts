import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import {
  dedupeAndMergeSkillEntries,
  extractSkillFilesFromTarGz,
  installSkillDirect,
  listInstalledSkillSlugs,
  AWESOME_SKILL_FEEDS,
  GITHUB_SKILL_TOPICS,
  parseAwesomeSkillsMarkdown,
  parseGithubSkillUrl,
  parseSkillFrontmatter,
  uninstallSkill,
  type SkillCatalogEntry,
} from "../src/freecode-skills-catalog"

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "fc-skills-test-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("Dedicated Skills Library Backend — next22.md Phase 2", () => {
  it("parses GitHub skill URLs safely and rejects path traversal subpaths", () => {
    expect(parseGithubSkillUrl("https://github.com/anthropics/skills")).toEqual({
      repoSlug: "anthropics/skills",
      branch: undefined,
      skillPath: undefined,
    })
    expect(parseGithubSkillUrl("https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices")).toEqual({
      repoSlug: "vercel-labs/agent-skills",
      branch: "main",
      skillPath: "skills/react-best-practices",
    })
    expect(parseGithubSkillUrl("https://github.com/acme/repo/blob/master/skills/pdf/SKILL.md")).toEqual({
      repoSlug: "acme/repo",
      branch: "master",
      skillPath: "skills/pdf",
    })
    expect(parseGithubSkillUrl("https://github.com/acme/repo/tree/main/../../etc/passwd")).toEqual({
      repoSlug: "acme/repo",
      branch: "main",
      skillPath: undefined,
    })
    expect(parseGithubSkillUrl("https://example.com/not-github")).toBeNull()
  })

  it("parses YAML SKILL.md frontmatter, triggers, allowed-tools, bins & envHints", () => {
    const md = `---
name: "deploy-laravel"
description: >
  Automated Laravel deployment checks
  and cache warmup workflow.
license: MIT
triggers:
  - deploy laravel
  - warm cache
allowed-tools: [Bash, Read, Edit]
---

# Deploy Laravel

Go ahead and run checks carefully.

\`\`\`bash
php artisan config:cache
composer install --no-dev
export DEPLOY_API_KEY="$DEPLOY_API_KEY"
\`\`\`

Also check \`git status\` before pushing.
`
    const parsed = parseSkillFrontmatter(md)
    expect(parsed.name).toBe("deploy-laravel")
    expect(parsed.description).toBe("Automated Laravel deployment checks and cache warmup workflow.")
    expect(parsed.license).toBe("MIT")
    expect(parsed.triggers).toEqual(["deploy laravel", "warm cache"])
    expect(parsed.allowedTools).toEqual(["Bash", "Read", "Edit"])
    expect(parsed.requiredBins).toContain("php")
    expect(parsed.requiredBins).toContain("composer")
    expect(parsed.requiredBins).toContain("git")
    // "Go ahead" in prose must NOT false-positive as the `go` binary
    expect(parsed.requiredBins).not.toContain("go")
    expect(parsed.envHints).toEqual(["DEPLOY_API_KEY"])
    expect(parsed.bodyPreview).toContain("# Deploy Laravel")

    // Also support indented plain YAML multiline scalar (no > or |, used by vercel-labs/agent-skills)
    const plainMultiline = `---
name: vercel-composition-patterns
description:
  React composition patterns that scale.
  Includes React 19 API changes.
license: MIT
---
# Body
`
    const parsedMulti = parseSkillFrontmatter(plainMultiline)
    expect(parsedMulti.description).toBe("React composition patterns that scale. Includes React 19 API changes.")
  })

  it("parses VoltAgent awesome-agent-skills markdown categories, single skills, packs & dedupes", () => {
    const md = `
## Table of Contents
- [Skipped](https://github.com/foo/skip-toc) - ignored

### Frontend & React
- [React Best Practices](https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices) - Performance rules for React & Next.js
- **[testmu-ai/jest-skill](https://github.com/LambdaTest/agent-skills/tree/main/jest-skill)** - Generate Jest unit tests
- [Web Design Pack](https://github.com/acme/web-skills) - Multi-skill pack requiring OPENAI_API_KEY
- [React Duplicate](https://github.com/VERCEL-LABS/agent-skills/tree/main/skills/react-best-practices) - dup

## Contributing
- [SkipMe](https://github.com/foo/contrib) - ignored
`
    const parsed = parseAwesomeSkillsMarkdown(md)
    expect(parsed.length).toBe(3)

    const jest = parsed.find((x) => x.name === "testmu-ai/jest-skill")!
    expect(jest.format).toBe("single")
    expect(jest.skillPath).toBe("jest-skill")

    const react = parsed.find((x) => x.name === "React Best Practices")!
    expect(react.format).toBe("single")
    expect(react.repoSlug).toBe("vercel-labs/agent-skills")
    expect(react.skillPath).toBe("skills/react-best-practices")
    expect(react.category).toBe("Frontend & React")
    expect(react.androidReady).toBe(true)

    const pack = parsed.find((x) => x.name === "Web Design Pack")!
    expect(pack.format).toBe("pack")
    expect(pack.installCommand).toBe("npx skills add acme/web-skills")
    expect(pack.envHints).toEqual(["OPENAI_API_KEY"])
  })

  it("merges cross-source duplicates while keeping distinct skills inside the same repo separate", () => {
    const entries: SkillCatalogEntry[] = [
      {
        id: "skill-awesome-1",
        name: "pdf-helper",
        description: "Community agent skill from anthropics/skills",
        source: "VoltAgent/awesome-agent-skills",
        sources: ["awesome-skills"],
        url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
        repoSlug: "anthropics/skills",
        skillPath: "skills/pdf",
        format: "single",
        category: "Documents",
        androidReady: true,
      },
      {
        id: "skill-official-1",
        name: "pdf",
        description: "Official Anthropic SKILL.md for creating and editing PDF documents.",
        source: "anthropics/skills",
        sources: ["Official"],
        url: "https://github.com/anthropics/skills/tree/main/skills/pdf",
        repoSlug: "anthropics/skills",
        skillPath: "skills/pdf",
        format: "single",
        verified: true,
        stars: 8500,
        requiredBins: ["pdftoppm"],
        envHints: ["PDF_TOKEN"],
        androidReady: true,
      },
      {
        id: "skill-official-2",
        name: "docx",
        description: "Official Anthropic SKILL.md for Word documents.",
        source: "anthropics/skills",
        sources: ["Official"],
        url: "https://github.com/anthropics/skills/tree/main/skills/docx",
        repoSlug: "anthropics/skills",
        skillPath: "skills/docx",
        format: "single",
        verified: true,
        androidReady: true,
      },
    ]

    const merged = dedupeAndMergeSkillEntries(entries)
    expect(merged.length).toBe(2)

    const pdf = merged.find((x) => x.skillPath === "skills/pdf")!
    expect(pdf.name).toBe("pdf")
    expect(pdf.verified).toBe(true)
    expect(pdf.sources).toEqual(["awesome-skills", "Official"])
    expect(pdf.category).toBe("Documents")
    expect(pdf.stars).toBe(8500)
    expect(pdf.requiredBins).toEqual(["pdftoppm"])
    expect(pdf.envHints).toEqual(["PDF_TOKEN"])
    expect(pdf.description).toBe("Official Anthropic SKILL.md for creating and editing PDF documents.")
  })

  it("installs single SKILL.md directly into skills dir and lists installed slugs", async () => {
    const dir = makeTempDir()
    const skillMd = "---\nname: react-perf\ndescription: Fast React rules\n---\n\n# React Perf\n"
    let fetchedUrl = ""
    const mockFetch = (async (input: string | URL | Request) => {
      fetchedUrl = String(input)
      return new Response(skillMd, { status: 200 })
    }) as unknown as typeof fetch

    const res = await installSkillDirect({
      name: "React Perf",
      url: "https://github.com/vercel-labs/agent-skills/tree/main/skills/react-perf",
      format: "single",
      skillsDirOverride: dir,
      fetchImpl: mockFetch,
    })

    expect(res.ok).toBe(true)
    expect(res.mode).toBe("direct")
    expect(res.id).toBe("react-perf")
    expect(fetchedUrl).toBe("https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/react-perf/SKILL.md")
    expect(existsSync(join(dir, "react-perf", "SKILL.md"))).toBe(true)
    expect(listInstalledSkillSlugs(dir)).toEqual(["react-perf"])

    const bad = await installSkillDirect({
      repoSlug: "invalid;rm -rf /",
      format: "pack",
      skillsDirOverride: dir,
    })
    expect(bad.ok).toBe(false)
    expect(bad.status).toBe(400)
  })

  it("enforces strict path and symlink containment in uninstallSkill", () => {
    const base = makeTempDir()
    const skillsDir = join(base, "skills")
    const outsideDir = join(base, "outside-secret")
    mkdirSync(skillsDir, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })
    writeFileSync(join(outsideDir, "SKILL.md"), "secret", "utf8")

    // Valid installed skill
    const goodDir = join(skillsDir, "my-skill")
    mkdirSync(goodDir, { recursive: true })
    writeFileSync(join(goodDir, "SKILL.md"), "# Good Skill", "utf8")

    // Symlink escaping skillsDir
    const escapeLink = join(skillsDir, "escape-link")
    symlinkSync(outsideDir, escapeLink)

    expect(uninstallSkill("../outside-secret", skillsDir).ok).toBe(false)
    expect(uninstallSkill("a/b", skillsDir).ok).toBe(false)
    expect(uninstallSkill("a\\b", skillsDir).ok).toBe(false)
    expect(uninstallSkill("escape-link", skillsDir).ok).toBe(false)
    expect(existsSync(join(outsideDir, "SKILL.md"))).toBe(true)

    expect(uninstallSkill("missing-skill", skillsDir).status).toBe(404)

    const removed = uninstallSkill("my-skill", skillsDir)
    expect(removed.ok).toBe(true)
    expect(removed.removed).toBe("my-skill")
    expect(existsSync(goodDir)).toBe(false)
  })

  it("extracts SKILL.md files from .tar.gz packs safely while ignoring symlinks & traversal", async () => {
    const makeTarEntry = (name: string, content: string, typeFlag = "0"): Buffer => {
      const header = Buffer.alloc(512, 0)
      header.write(name, 0, Math.min(name.length, 100), "utf8")
      const data = Buffer.from(content, "utf8")
      header.write(data.length.toString(8).padStart(11, "0"), 124, 12, "utf8")
      header.write(typeFlag, 156, 1, "utf8")
      const paddedLen = Math.ceil(data.length / 512) * 512
      const payload = Buffer.alloc(paddedLen, 0)
      data.copy(payload)
      return Buffer.concat([header, payload])
    }

    const tarBuf = Buffer.concat([
      makeTarEntry("superpowers-main/skills/tdd/SKILL.md", "---\nname: tdd\ndescription: TDD workflow\n---\n# TDD"),
      makeTarEntry("superpowers-main/skills/evil/../escape/SKILL.md", "should skip"),
      makeTarEntry("superpowers-main/skills/sym/SKILL.md", "symlink target", "2"),
      makeTarEntry("superpowers-main/skills/plan/README.md", "not a skill"),
      Buffer.alloc(1024, 0),
    ])
    const gz = gzipSync(tarBuf)

    const extracted = extractSkillFilesFromTarGz(gz, "superpowers")
    expect(extracted.length).toBe(1)
    expect(extracted[0].slug).toBe("tdd")
    expect(extracted[0].content).toContain("# TDD")

    const dir = makeTempDir()
    const mockFetch = (async () => new Response(gz, { status: 200 })) as unknown as typeof fetch
    const res = await installSkillDirect({
      name: "obra/superpowers",
      url: "https://github.com/obra/superpowers",
      format: "pack",
      skillsDirOverride: dir,
      fetchImpl: mockFetch,
    })
    expect(res.ok).toBe(true)
    expect(res.mode).toBe("pack")
    expect(res.installedCount).toBe(1)
    expect(res.installedSkills).toEqual(["tdd"])
    expect(existsSync(join(dir, "tdd", "SKILL.md"))).toBe(true)

    // Verify HEAD tarball URL is used for ANY default branch + GNU LongName ('L') extraction
    const longPath = "repo-dev/plugins/community/very-deep/skills/super-custom-workflow-skill/SKILL.md"
    const longEntry = makeTarEntry("././@LongLink", `${longPath}\0`, "L")
    const shortHeader = makeTarEntry("repo-dev/plugins/truncated", "# Long Skill\n", "0")
    const longGz = gzipSync(Buffer.concat([longEntry, shortHeader, Buffer.alloc(1024, 0)]))
    let requestedUrl = ""
    const headFetch = (async (input: string | URL | Request) => {
      requestedUrl = String(input)
      return new Response(longGz, { status: 200 })
    }) as unknown as typeof fetch
    const headDir = makeTempDir()
    const headRes = await installSkillDirect({
      name: "custom/dev-repo",
      url: "https://github.com/custom/dev-repo",
      format: "pack",
      skillsDirOverride: headDir,
      fetchImpl: headFetch,
    })
    expect(requestedUrl).toBe("https://codeload.github.com/custom/dev-repo/tar.gz/HEAD")
    expect(headRes.ok).toBe(true)
    expect(headRes.installedSkills).toEqual(["super-custom-workflow-skill"])

    // Verify npm-only skill pack extraction via registry dist.tarball
    const npmGz = gzipSync(Buffer.concat([
      makeTarEntry("package/skills/npm-helper/SKILL.md", "---\nname: npm-helper\n---\n# NPM Helper"),
      Buffer.alloc(1024, 0),
    ]))
    const npmFetch = (async (input: string | URL | Request) => {
      const u = String(input)
      if (u.endsWith("/latest")) {
        return new Response(JSON.stringify({ dist: { tarball: "https://registry.npmjs.org/acme-skill/-/acme-skill-1.0.0.tgz" } }), { status: 200 })
      }
      return new Response(npmGz, { status: 200 })
    }) as unknown as typeof fetch
    const npmDir = makeTempDir()
    const npmRes = await installSkillDirect({
      repoSlug: "npm/acme-skill",
      url: "https://www.npmjs.com/package/acme-skill",
      format: "pack",
      skillsDirOverride: npmDir,
      fetchImpl: npmFetch,
    })
    expect(npmRes.ok).toBe(true)
    expect(npmRes.installedSkills).toEqual(["npm-helper"])
    expect(existsSync(join(npmDir, "npm-helper", "SKILL.md"))).toBe(true)
  })

  it("wires ComposioHQ awesome feed & multi-topic GitHub search with cross-feed dedupe (next23.md Phase 4)", () => {
    expect(AWESOME_SKILL_FEEDS.map((f) => f.id)).toEqual(["voltagent", "composio"])
    expect(GITHUB_SKILL_TOPICS).toEqual(["topic:agent-skills", "topic:claude-skills"])

    const md = `
## Coding
- [Shared React Skill](https://github.com/acme/shared-skill/tree/main/skills/react-perf) - Fast React performance tips
`
    const f1 = parseAwesomeSkillsMarkdown(md, "VoltAgent/awesome-agent-skills", "awesome-skills")
    const f2 = parseAwesomeSkillsMarkdown(md, "ComposioHQ/awesome-claude-skills", "awesome-claude-skills")
    expect(f1).toHaveLength(1)
    expect(f2).toHaveLength(1)
    const merged = dedupeAndMergeSkillEntries([...f1, ...f2])
    expect(merged).toHaveLength(1)
    expect(merged[0].sources).toEqual(["awesome-skills", "awesome-claude-skills"])
  })
})
