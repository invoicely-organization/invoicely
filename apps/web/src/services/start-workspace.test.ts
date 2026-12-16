import { describe, expect, it } from 'vitest';
import { startWorkspaceId } from './start-workspace';

describe('startWorkspaceId', () => {
  it('opens the own workspace when it has companies (Мария, also invited by Йоан)', () => {
    const workspaces = [
      { id: 'yoan', own: false, companies: 2 },
      { id: 'maria', own: true, companies: 3 },
    ];
    expect(startWorkspaceId(workspaces)).toBe('maria');
  });

  it('opens the first workspace with companies when the own one is empty (Петър, invited by Мария)', () => {
    const workspaces = [
      { id: 'petar', own: true, companies: 0 },
      { id: 'empty', own: false, companies: 0 },
      { id: 'maria', own: false, companies: 1 },
    ];
    expect(startWorkspaceId(workspaces)).toBe('maria');
  });

  it('opens the own empty workspace when no workspace has companies (Ива, new)', () => {
    expect(startWorkspaceId([{ id: 'iva', own: true, companies: 0 }])).toBe('iva');
  });
});
