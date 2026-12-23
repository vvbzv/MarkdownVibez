import type { BlockContext } from '@lezer/markdown';

interface BlockContextInput {
  input: { length: number; read(from: number, to: number): string };
}

/** Access the parser input through `BlockContext` (internal but stable). */
export function documentInput(
  cx: BlockContext,
): BlockContextInput['input'] | null {
  const input = (cx as unknown as Partial<BlockContextInput>).input;
  return input && typeof input.read === 'function' ? input : null;
}
