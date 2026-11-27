import { describe, expect, it } from 'vitest';
import { createMemoryHub, type MatchStart } from '../src/net';

const tick = () => new Promise((r) => setTimeout(r, 5));

describe('net (memory hub)', () => {
  it('joins, readies, starts a match, relays actions and per-seat views', async () => {
    const hub = createMemoryHub({ pingMs: 50 });
    const host = await hub.host('Asha', 'dots-and-boxes', { cols: 3, rows: 3 });
    const g1 = await hub.join(host.code, 'Ben');
    const g2 = await hub.join(host.code, 'Chen');
    await tick();
    expect(host.lobby.slots.filter((s) => s.kind !== 'empty').map((s) => s.name)).toEqual(['Asha', 'Ben', 'Chen']);
    expect(g1.lobby.game).toBe('dots-and-boxes');

    g1.setReady(true);
    g2.setReady(true);
    await tick();
    expect(host.lobby.slots[1]!.ready).toBe(true);

    const starts: MatchStart[] = [];
    const views: unknown[] = [];
    g1.onMatchStart = (s) => starts.push(s);
    g2.onMatchStart = (s) => starts.push(s);
    g2.onView = (v) => views.push(v);
    host.startMatch((slot) => ({ game: 'dots-and-boxes', settings: {}, seat: slot, players: [0, 1, 2].map((i) => ({ seat: i, name: `P${i}`, kind: 'human' as const })), view: { hello: slot }, match: 0 }));
    await tick();
    expect(starts.map((s) => s.seat).sort()).toEqual([1, 2]);

    const acts: [number, unknown][] = [];
    host.onAction = (slot, a) => acts.push([slot, a]);
    g1.sendAction({ line: 4 });
    await tick();
    expect(acts).toEqual([[1, { line: 4 }]]);

    host.sendViews((slot) => ({ for: slot }));
    await tick();
    expect(views).toEqual([{ for: 2 }]);

    host.close();
    await tick();
  });

  it('host can switch the game in the lobby and guests see it', async () => {
    const hub = createMemoryHub({ pingMs: 50 });
    const host = await hub.host('Asha', 'dots-and-boxes', {});
    const g = await hub.join(host.code, 'Ben');
    host.setGame('sos', { size: 6 });
    await tick();
    expect(g.lobby.game).toBe('sos');
    expect(g.lobby.settings).toEqual({ size: 6 });
    host.close();
    await tick();
  });

  it('rejects a seventh player', async () => {
    const hub = createMemoryHub({ pingMs: 50 });
    const host = await hub.host('H', 'dots-and-boxes', {});
    for (let i = 0; i < 5; i++) await hub.join(host.code, `G${i}`);
    await expect(hub.join(host.code, 'late')).rejects.toThrow(/full/);
    host.close();
    await tick();
  });
});
