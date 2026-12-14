# Write a visual plugin

A visual plugin is an Angular standalone component registered at build time. Authors use a top-level Markdown fence with the language `visual` and one JSON object. This example works in both Read and Preview.

````markdown
```visual
{"type":"callout","version":1,"data":{"title":"Reminder","text":"Describe what the reader should remember."}}
```
````

The renderer uses Marked tokens to recognize top-level fences. Ordinary fenced code, including fences nested inside a list or quote, is rendered as code. The envelope contains a lowercase type slug, a positive integer version and plugin data. Invalid JSON, unknown types, unsupported versions and invalid data have readable placeholders.

## Add and register a component

1. Under [apps/web/src/visuals](../apps/web/src/visuals/), create a standalone component and a Zod schema for its configuration. Use `z.strictObject` and bound user-controlled strings and lists where practical.
2. Give the component a `data` input declared with `input.required<z.infer<typeof yourSchema>>()`. Render strings with Angular interpolation. Keep arbitrary HTML and script evaluation out of the component. [The callout component](../apps/web/src/visuals/callout.ts) shows the pattern.
3. In [registry.ts](../apps/web/src/visuals/registry.ts), import the component and its schema and add `defineVisual('your-type', 1, yourSchema, YourComponent)` to the registration list. The registry parses inputs and passes the resulting data to Angular's component outlet. Register a new version for an incompatible data change.
4. Run `npm run build`. Try a valid fence and invalid configuration in both Read and Preview. Add a case to [the Playwright smoke suite](../apps/web/test/workspace.spec.ts) if the renderer or registration contract changes, then run `npm run test:browser`.

Future interactive visuals can keep display state in component-local Signals and derive display values with `computed`. Treat the validated input as configuration. Each rendered instance owns its state and tears down listeners through Angular's lifecycle. Keep document persistence in the editor and registry-independent.
