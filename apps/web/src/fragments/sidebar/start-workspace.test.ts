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

  it('waits while the companies of a workspace are not known and the own one has none', () => {
    const workspaces = [
      { id: 'petar', own: true, companies: 0 },
      { id: 'maria', own: false, companies: undefined },
    ];
    expect(startWorkspaceId(workspaces)).toBeUndefined();
  });

  it('does not wait for the others when the own workspace has companies', () => {
    const workspaces = [
      { id: 'yoan', own: false, companies: undefined },
      { id: 'maria', own: true, companies: 3 },
    ];
    expect(startWorkspaceId(workspaces)).toBe('maria');
  });
});
