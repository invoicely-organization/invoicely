// @vitest-environment jsdom
// INV-221 К2 and К3: while the user is logged in and the tab is visible the web asks GET /health of the api every 10
// minutes; a hidden tab asks nothing, and a tab shown again after more than 10 minutes asks at once. In the browser:
// e2e/scenarios/inv221-survur.spec.ts (К1, К2, К4).
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { apiBaseUrl } from '../config';
import { useKeepApiAwake } from './keep-api-awake';

const MINUTE = 60 * 1000;
let asked: string[];
let visibility: DocumentVisibilityState;

function Frame(): null {
  useKeepApiAwake();
  return null;
}

function show(state: DocumentVisibilityState): void {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? 'GET'} ${url}`);
    return Promise.reject(new TypeError('the api sleeps'));
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('INV-221: the api does not fall asleep while the platform is open', () => {
  test('К2: logged in, the tab visible and 25 minutes without an action: 2 requests GET /health, 10 minutes apart', () => {
    render(<Frame />);
    expect(asked).toEqual([]); // the first request of the visit is the one of index.html (К1)

    vi.advanceTimersByTime(10 * MINUTE - 1);
    expect(asked).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(asked).toEqual([`GET ${apiBaseUrl}/health`]); // К2: "през 10 минути"
    vi.advanceTimersByTime(15 * MINUTE);
    expect(asked).toEqual([`GET ${apiBaseUrl}/health`, `GET ${apiBaseUrl}/health`]); // К2: "поне 2 заявки" за 25 минути
  });

  test('К3: a hidden tab asks nothing; shown again after more than 10 minutes it asks once at once', () => {
    render(<Frame />);
    show('hidden');
    vi.advanceTimersByTime(45 * MINUTE);
    expect(asked).toEqual([]); // К3: "заявки GET /health не тръгват"

    show('visible');
    expect(asked).toEqual([`GET ${apiBaseUrl}/health`]); // К3: "тръгва една веднага"
  });

  test('К3: a tab shown again before 10 minutes have passed asks nothing until its time comes', () => {
    render(<Frame />);
    vi.advanceTimersByTime(10 * MINUTE);
    expect(asked).toHaveLength(1);
    show('hidden');
    vi.advanceTimersByTime(4 * MINUTE);
    show('visible');
    expect(asked).toHaveLength(1);
    vi.advanceTimersByTime(6 * MINUTE);
    expect(asked).toHaveLength(2);
  });

  test('К4: after the frame is gone (the user logged out) nothing more is asked', () => {
    const { unmount } = render(<Frame />);
    unmount();
    vi.advanceTimersByTime(60 * MINUTE);
    show('hidden');
    show('visible');
    expect(asked).toEqual([]);
  });

  test('a failed request is not an error of the screen', async () => {
    render(<Frame />);
    vi.advanceTimersByTime(10 * MINUTE);
    await vi.runOnlyPendingTimersAsync();
    expect(asked.length).toBeGreaterThan(0);
  });
});
