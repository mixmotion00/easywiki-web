# How to use EasyWiki

Use this page as a Markdown reference. In the built-in guide, choose **Markdown source** to see how the examples are written. In an editable wiki, use **Edit** to see the source and **Preview** to check the result. Open [Markdown practice](markdown-practice.md) for examples you can copy into a note.

## Create and edit a note

1. From **All wikis**, choose **Create Wiki Project** and select an empty folder. To open an existing project, choose **Browse Project** and select the folder that contains its `wiki.json`.
2. Open the wiki and choose **New chapter**, then **New page**. Choose a chapter when creating the page. The sidebar lists the pages in that wiki.
3. In **Edit**, type or paste Markdown. Choose **Preview** to see your draft and **Save changes** to write it to disk.
4. Return to **Read** to see the saved page. Choose **Cancel** in Edit or Preview to discard an unsaved draft.

Use **On this page** to jump between headings. On a narrow screen, choose **Chapters** to open the page list. The theme button in the top bar switches between light and dark.

## Bold, italics and highlighted text

Place the paired characters directly against the text.

| Markdown you type | What you see |
| --- | --- |
| `**bold text**` | **bold text** |
| `*italic text*` | *italic text* |
| `***bold and italic***` | ***bold and italic*** |
| `~~crossed out~~` | ~~crossed out~~ |
| `==highlighted text==` | ==highlighted text== |
| `` `inline code` `` | `inline code` |

Use inline code for filenames, commands and short snippets. Put a backslash before a Markdown character to show it literally. For example, `\*literal asterisks\*` displays as \*literal asterisks\*.

## Headings, paragraphs and dividers

Start a note with `#` and the page title. Use `##` for main sections and `###` for subsections. Add a blank line between paragraphs. End a line with a backslash for a line break within the same paragraph.

```markdown
# Page title

## Main section

A paragraph goes here.

### Subsection

First line\
Second line

---

A new topic starts after the divider.
```

## Bullet lists, numbered steps and checklists

Use `-` for bullets, `1.` for numbered steps, and `- [ ]` or `- [x]` for checklist items. Indent an item to nest it beneath the previous one. Change checklist items in Edit mode.

```markdown
- Plan the note
  - Pick a title
  - Gather examples

1. Write a first draft.
2. Check it in Preview.

- [x] Add a title
- [ ] Check the links
```

- [x] Add a title
- [ ] Check the links

## Quotes and tables

Start a line with `>` to set it apart as a quote. Add a blank line before a table and use a dashed row to separate the header from the data.

```markdown
> Check that each heading makes sense when read by itself.

| Format | Use it for |
| --- | --- |
| List | Steps or items |
| Table | Comparing the same details across items |
```

> Check that each heading makes sense when read by itself.

| Format | Use it for |
| --- | --- |
| List | Steps or items |
| Table | Comparing the same details across items |

## Links to pages and headings

Use `[label](destination)`. A link to a page in the same folder can use just its Markdown filename. For a heading on this page, use its lowercase words joined by hyphens after `#`. For an external link, use the full URL.

```markdown
[Markdown practice](markdown-practice.md)
[Bold, italics and highlighted text](#bold-italics-and-highlighted-text)
[Example website](https://example.com)
```

Jump back to [Bold, italics and highlighted text](#bold-italics-and-highlighted-text) to see how a heading link works.

## Fenced code, colors and copying

Put a line of three backticks before and after a multiline snippet. Add a language after the opening backticks for syntax highlighting. **Copy code** copies the text and indentation of a code block so you can paste it elsewhere.

- For programming and scripting, use `csharp`, `python`, `javascript`, `typescript`, `cpp`, `c`, `java`, `rust`, `go`, `php`, `ruby`, `swift`, `kotlin`, `bash`, `powershell`, or `dart`.
- For markup, queries, and configuration, use `html`, `css`, `xml`, `markdown`, `sql`, `graphql`, `json`, `yaml`, `dockerfile`, `toml`, or `ini`.
- Use `asm` for ARM or Intel x86, or specify `armasm` or `x86asm` directly.
- Use `mermaid` to highlight diagram source and `text` for code-style formatting with no syntax colors.

````markdown
```csharp
string name = "Sam";
Console.WriteLine($"Hello, {name}!");
```
````

```csharp
string name = "Sam";
Console.WriteLine($"Hello, {name}!");
```

## Images and alt text

In **Edit**, choose **Add image**, paste a clipboard image, or drag a file onto the editor. EasyWiki accepts PNG, JPEG, WebP and GIF files up to 5 MiB. It inserts the image reference at the cursor. Replace the text inside the brackets with a short description of what the image conveys.

```markdown
![The note and its image live in separate folders inside the same wiki.](../../assets/images/wiki-layout.svg)
```

![The note and its image live in separate folders inside the same wiki.](../../assets/images/wiki-layout.svg)

## Callouts

Use a callout for a reminder that needs its own block. Start a fence with `visual` on its own line outside a list or quote. Supply the callout title and text as JSON using double quotes.

````markdown
```visual
{"type":"callout","version":1,"data":{"title":"Write for your future self","text":"Include enough context that you can use the note a month later."}}
```
````

```visual
{"type":"callout","version":1,"data":{"title":"Write for your future self","text":"Include enough context that you can use the note a month later."}}
```

## Recover drafts and back up notes

- **After a reload** — Open the page and switch to **Edit** to resume a text draft stored in this browser. Reattach any unsaved image files and remove their old Markdown references.
- **When a saved page changed somewhere else** — Choose **Load saved version**, compare it with your retained draft, and merge changes in Edit. Choose **Use current revision** when your draft is ready to save against the latest version.
- **For backups** — Use **Open Project Folder** to locate your wiki. Stop EasyWiki and copy the whole folder, including `wiki.json`, its Markdown files and its images.
