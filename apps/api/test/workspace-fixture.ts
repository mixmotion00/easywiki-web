import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Wiki } from '@easywiki/contracts';

export function seedWorkspace(root: string, guide: string | URL) {
  cpSync(guide, join(root, 'easywiki-guide'), { recursive: true });

  const wikis: Wiki[] = [
    { schemaVersion: 1, id: 'kubernetes', title: 'Kubernetes & Microservices', description: '', chapters: [
      { id: 'workloads', title: 'Workloads', pages: [
        { id: 'pods', title: 'Pods', path: 'chapters/workloads/pods.md' },
        { id: 'deployments', title: 'Deployments', path: 'chapters/workloads/deployments.md' },
      ] },
      { id: 'networking', title: 'Networking', pages: [
        { id: 'services', title: 'Services', path: 'chapters/networking/services.md' },
      ] },
    ] },
    { schemaVersion: 1, id: 'reverse-engineering', title: 'Reverse Engineering Fundamentals', description: '', chapters: [
      { id: 'machine-state', title: 'Machine state', pages: [
        { id: 'registers', title: 'Registers', path: 'chapters/machine-state/registers.md' },
        { id: 'stack-memory', title: 'Stack Memory', path: 'chapters/machine-state/stack-memory.md' },
      ] },
      { id: 'binary-operations', title: 'Binary operations', pages: [
        { id: 'bitwise-operations', title: 'Bitwise Operations', path: 'chapters/binary-operations/bitwise-operations.md' },
      ] },
    ] },
  ];
  const bodies: Record<string, string> = {
    pods: [
      '```visual\n{"type":"callout","version":1,"data":{"title":"Key concept","text":"Wiki fixture."}}\n```',
      '![One pod encloses two containers that share a network and a volume.](../../assets/images/pod-layout.svg)',
      '## A short example\n\nFixture text.',
    ].join('\n\n'),
    deployments: '```bash\nkubectl rollout status deployment/web\n```',
    registers: '![Stack frame](../../assets/images/stack-frame.svg)',
  };
  function write(path: string, content: string) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  for (const wiki of wikis) {
    write(`${wiki.id}/wiki.json`, JSON.stringify(wiki));
    for (const page of wiki.chapters.flatMap(chapter => chapter.pages)) {
      write(`${wiki.id}/${page.path}`, `# ${page.title}\n\n${bodies[page.id] ?? 'Wiki fixture.'}\n`);
    }
  }
  const diagram = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="blue"/></svg>';
  write('kubernetes/assets/images/pod-layout.svg', diagram);
  write('reverse-engineering/assets/images/stack-frame.svg', diagram);
}
