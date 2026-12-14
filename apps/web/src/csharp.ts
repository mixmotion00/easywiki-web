import type { LanguageFn, Mode } from 'highlight.js';
import csharp from 'highlight.js/lib/languages/csharp';

// Add scopes for common declarations and calls to the standard C# grammar.
export const csharpWithIdentifiers: LanguageFn = hljs => {
  const language = csharp(hljs);
  const keywordGroups = Object.values(language.keywords ?? {});
  const keywords = new Set(keywordGroups.flatMap(group =>
    (Array.isArray(group) ? group : typeof group === 'string' ? group.split(/\s+/) : [])
      .map(word => word.split('|')[0])));

  const declaration: Mode = {
    match: [
      /\b(?:var|bool|byte|char|decimal|double|dynamic|float|int|long|nint|nuint|object|sbyte|short|string|uint|ulong|ushort|[A-Z]\w*)(?:<[\w.,? \t]+>)?(?:\?|\[\])*/,
      /[ \t]+/,
      /@?[A-Za-z_]\w*(?=[ \t]*(?:[=;),]|\bin\b))/,
    ],
    scope: { 3: 'variable' },
    relevance: 0,
  };
  const call: Mode = {
    match: /\b[A-Za-z_]\w*(?=[ \t]*\()/,
    scope: 'title.function',
    relevance: 0,
    'on:begin': (match, response) => {
      if (keywords.has(match[0])) response.ignoreMatch();
    },
  };

  const method = language.contains.find(mode => mode.className === 'function');
  const parameters = method?.contains?.find(mode => mode !== 'self' && mode.className === 'params');
  if (parameters && parameters !== 'self') parameters.contains?.push(declaration);
  language.contains.push(declaration, call);
  return language;
};
