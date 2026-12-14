# EasyWiki workspace rules

- Use the npm workspace, Node 24 LTS and the checked-in npm lockfile. Native npm is the primary workflow. Keep the API on IPv4 loopback and preserve the Angular proxy's original Host and Origin headers.
- Keep UI filesystem access behind the typed HTTP client, application services and the storage interface. Store each wiki as a portable directory with a versioned manifest.
- Validate untrusted data at the HTTP boundary and enforce wiki-specific file boundaries in the filesystem adapter. Serialize writes within a wiki, compare revisions on page saves, and never overwrite content during creation or delete user data as recovery.
- Read and Preview use the same Markdown renderer. Keep raw HTML inert, sanitize rendered output and allow only wiki-local image paths and preview object URLs created by the editor. Plugins remain compiled, registered Angular components with versioned, validated inputs.
- Use isolated content roots for automated tests. Record test commands and outcomes in the implementation status. Do not deploy, add cloud services or place private information in samples.
