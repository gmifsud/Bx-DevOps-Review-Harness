import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs';
import path from 'path';
import { ConfigError } from '../../core/domain/errors';

/** Returns an empty object when the file does not exist. A damaged file is an error, so it is never overwritten. */
export function readJsonObject(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value;
  } catch {
    // Reported below, without the content.
  }
  throw new ConfigError(`${file} is damaged. Repair or delete it, then start Bx again.`);
}

/** Writes beside the target and renames, so a crash leaves the old file or the new one, never half of one. */
export function writeJsonObject(file: string, value: object): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(temporary, file);
}
