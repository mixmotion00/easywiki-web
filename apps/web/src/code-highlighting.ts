import hljs from 'highlight.js/lib/core';
import armasm from 'highlight.js/lib/languages/armasm';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import dart from 'highlight.js/lib/languages/dart';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import graphql from 'highlight.js/lib/languages/graphql';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import plaintext from 'highlight.js/lib/languages/plaintext';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import x86asm from 'highlight.js/lib/languages/x86asm';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { csharpWithIdentifiers } from './csharp';
import { mermaid } from './mermaid';

const languages = {
  armasm, bash, c, cpp, csharp: csharpWithIdentifiers, css, dart, dockerfile, go, graphql, ini,
  java, javascript, json, kotlin, markdown, mermaid, php, plaintext, powershell, python, ruby,
  rust, sql, swift, typescript, x86asm, xml, yaml,
};

for (const [name, grammar] of Object.entries(languages)) hljs.registerLanguage(name, grammar);
hljs.registerAliases(['asm', 'arm64'], { languageName: 'armasm' });

export function highlightCode(source: string, language?: string): { label: string; html?: string } {
  const grammar = language ? hljs.getLanguage(language) : undefined;
  const label = language === 'asm' ? 'Assembly' : grammar?.name ?? language ?? 'Code';
  if (!language || !grammar || source.length >= 30_000) return { label };

  if (language === 'asm') {
    const detected = hljs.highlightAuto(source, ['armasm', 'x86asm']);
    if (detected.language) return { label, html: detected.value };
  }
  return { label, html: hljs.highlight(source, { language, ignoreIllegals: true }).value };
}
