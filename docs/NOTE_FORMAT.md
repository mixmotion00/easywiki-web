# EasyWiki note format for AI

Copy the prompt below and replace `[topic or source notes]`. Add an audience, references, or local files if you have them. In EasyWiki, use the generated H1 as the page title, then paste the full Markdown into **Edit** and check **Preview** before saving.

## Copy-paste prompt

````text
Create one EasyWiki note about [topic or source notes].

Audience and level (optional): [who will read it and what they already know]
References to use (optional): [links, excerpts, or source material]
Existing wiki pages or images (optional): [paths relative to the new note]

Follow this format:

1. Output only the finished Markdown. Start with exactly one `# Title` using a short, specific title. Skip the outer code fence, YAML front matter, and any message to me.
2. Write an opening paragraph that explains the topic and why it matters. Use `##` headings for the main sections and `###` only for subsections. Give each section a descriptive heading, such as “How binary search narrows the range.”
3. Use short paragraphs, bullets for related points, numbered lists for ordered steps, and tables when comparing items on the same criteria. Leave a blank line between blocks.
4. Include a small example when it helps the reader understand or apply the idea. Use inline backticks for commands, filenames, and code identifiers. Put multi-line code in fenced blocks with a language label. Use csharp for C#, bash for shell commands, and typescript for TypeScript.
5. Use standard Markdown links. Link to another page in this wiki with a known relative .md path, such as [Related note](related-note.md). Use external URLs for references and place them near the claims they support. Keep uncertain claims qualified and use only references you can verify or that I supplied.
6. Include an image only when I provide an existing relative path under the wiki's assets/images/ directory. Use descriptive alt text, as in ![What the diagram shows](../../assets/images/diagram.png). Omit image markup when no path is available.
7. Use Markdown for formatting. Skip raw HTML, scripts, Mermaid, and wiki-specific link syntax such as [[Page Title]]. For a note with one important reminder, use the optional EasyWiki callout below. Keep the fence at the top level and use valid JSON.
8. For a short phrase you want to highlight in EasyWiki, write ==key phrase==. Use **bold** for stronger emphasis and inline backticks for literal code.

```visual
{"type":"callout","version":1,"data":{"title":"Remember","text":"Write one specific reminder here."}}
```

Keep only the sections the topic needs. If I ask for a filename, use a short lowercase slug with hyphens, such as binary-search.md.
````

## Example note

````markdown
# Binary search

Binary search finds a value in a sorted list by ruling out half of the remaining candidates on each step. It works well when the list is large and you can access an item by its index.

## How the search narrows the range

1. Compare the target with the middle item.
2. If the target is smaller, search the left half. If it is larger, search the right half.
3. Stop when you find the target or the range becomes empty.

```visual
{"type":"callout","version":1,"data":{"title":"Check the input","text":"The list must already be sorted in the order the search expects."}}
```

## Find an item in Python

```python
from bisect import bisect_left

values = [2, 5, 8, 11]
target = 8
index = bisect_left(values, target)
found = index < len(values) and values[index] == target
```

`bisect_left` returns `2` here, and `found` is `True`. The equality check matters because the returned position can also be where a missing value would be inserted.
````
