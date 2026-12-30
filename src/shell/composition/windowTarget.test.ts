import path from 'path';
import { expect, test } from 'vitest';
import { windowTarget } from './windowTarget';

const dir = path.join('app', 'dist');

test('uses the development server only when one is given', () => {
  expect(windowTarget({ isPackaged: false, devServerUrl: 'http://127.0.0.1:5173', bundleDir: dir })).toEqual({
    url: 'http://127.0.0.1:5173',
  });
});

test('loads the built page that sits beside the main bundle', () => {
  expect(windowTarget({ isPackaged: false, bundleDir: dir })).toEqual({ file: path.join(dir, 'index.html') });
});

test('a packaged app ignores a development server address', () => {
  expect(windowTarget({ isPackaged: true, devServerUrl: 'http://evil.example', bundleDir: dir })).toEqual({
    file: path.join(dir, 'index.html'),
  });
});
