import type { InputSignal, Type } from '@angular/core';
import { slugSchema } from '@easywiki/contracts';
import { z } from 'zod';
import { CalloutComponent, calloutSchema } from './callout';

export type VisualBlock =
  | { kind: 'visual'; component: Type<unknown>; inputs: Record<string, unknown> }
  | { kind: 'visual-error'; message: string };

type Definition = {
  type: string;
  version: number;
  create: (data: unknown) => Extract<VisualBlock, { kind: 'visual' }> | undefined;
};

function defineVisual<T>(type: string, version: number, schema: z.ZodType<T>, component: Type<{ data: InputSignal<T> }>): Definition {
  return {
    type, version,
    create(data) {
      const parsed = schema.safeParse(data);
      if (parsed.success) return { kind: 'visual', component, inputs: { data: parsed.data } };
      return undefined;
    },
  };
}

const registry = new Map<string, Map<number, Definition>>();
for (const definition of [defineVisual('callout', 1, calloutSchema, CalloutComponent)]) {
  const versions = registry.get(definition.type) ?? new Map<number, Definition>();
  if (versions.has(definition.version)) throw new Error('Duplicate visual plugin registration.');
  versions.set(definition.version, definition);
  registry.set(definition.type, versions);
}

const envelopeSchema = z.strictObject({ type: slugSchema, version: z.number().int().positive(), data: z.unknown() });
const placeholder = (message: string): VisualBlock => ({ kind: 'visual-error', message });

export function resolveVisual(source: string): VisualBlock {
  if (source.length > 12 * 1024) return placeholder('Visual block exceeds the size limit.');
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    return placeholder('Visual block has invalid JSON.');
  }
  const envelope = envelopeSchema.safeParse(json);
  if (!envelope.success) return placeholder('Visual block needs a type, a version and configuration data.');
  const { type, version, data } = envelope.data;
  const versions = registry.get(type);
  if (!versions) return placeholder(`Unknown visual plugin “${type}”.`);
  const definition = versions.get(version);
  if (!definition) return placeholder(`Visual plugin “${type}” does not support version ${version}.`);
  return definition.create(data) ?? placeholder(`Visual plugin “${type}” has invalid configuration.`);
}
