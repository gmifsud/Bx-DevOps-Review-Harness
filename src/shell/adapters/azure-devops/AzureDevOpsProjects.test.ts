import { expect, test } from 'vitest';
import { AzureDevOpsProjects } from './AzureDevOpsProjects';

const named = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `${from + i}`, name: `P${from + i}` }));

test('reads every page of projects', async () => {
  const all = named(230);
  const projects = new AzureDevOpsProjects(async (top, skip) => all.slice(skip, skip + top));
  expect(await projects.listProjects()).toHaveLength(230);
});

test('sorts by name', async () => {
  const projects = new AzureDevOpsProjects(async () => [{ id: '1', name: 'beta' }, { id: '2', name: 'Alpha' }]);
  expect((await projects.listProjects()).map((p) => p.name)).toEqual(['Alpha', 'beta']);
});

test('an empty answer means the sign-in was refused, not that there are no projects', async () => {
  const projects = new AzureDevOpsProjects(async () => null as any);
  await expect(projects.listProjects()).rejects.toThrow(/did not accept/i);
});

test.each([
  ['a 401', Object.assign(new Error('Unauthorized'), { statusCode: 401 })],
  // The library's own words when discovery is answered with the sign-in page.
  ['a sign-in page', new Error('Failed to find api location for area: core id: 603fe2ac')],
])('a token refused with %s says so', async (_case, error) => {
  const projects = new AzureDevOpsProjects(async () => { throw error; });
  await expect(projects.listProjects()).rejects.toThrow(/did not accept/i);
});
