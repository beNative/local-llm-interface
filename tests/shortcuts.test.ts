import { describe, expect, it } from 'vitest';
import {
  ensureShortcutSettings,
  findShortcutConflicts,
  formatShortcut,
  getDefaultShortcutSettings,
  getEffectiveShortcut,
  getGlobalShortcutRegistrations,
  toElectronAccelerator,
} from '../shortcuts';

describe('shortcuts utilities', () => {
  it('fills missing shortcut actions with defaults', () => {
    const partial = {
      toggleCommandPalette: { app: 'Ctrl+P', global: { key: null, enabled: false } },
    };
    const ensured = ensureShortcutSettings(partial as any);
    expect(ensured.toggleCommandPalette.app).toBe('Ctrl+P');
    expect(ensured.startNewChat.app).toBeTruthy();
    expect(ensured.toggleChatSidebar.app).toMatch(/\+B$/);
    expect(ensured.openSettings.app).toBeTruthy();
  });

  it('converts shortcuts to Electron accelerators and display labels', () => {
    expect(toElectronAccelerator('Ctrl+Shift+K')).toBe('Control+Shift+K');
    expect(formatShortcut('Ctrl+K')).toContain('K');
  });

  it('returns effective app and global shortcuts', () => {
    const defaults = getDefaultShortcutSettings();
    expect(getEffectiveShortcut(defaults, 'toggleCommandPalette', 'app')).toBeTruthy();

    defaults.toggleCommandPalette.global = { key: 'Ctrl+Alt+K', enabled: true };
    const globalRegs = getGlobalShortcutRegistrations(defaults);
    expect(
      globalRegs.some(
        r => r.actionId === 'toggleCommandPalette' && r.accelerator === 'Control+Alt+K' && r.enabled,
      ),
    ).toBe(true);
  });

  it('detects duplicate app shortcut conflicts', () => {
    const settings = getDefaultShortcutSettings();
    const sharedKey = settings.startNewChat.app!;
    settings.openSettings.app = sharedKey;
    const conflicts = findShortcutConflicts(settings, 'app');
    expect(conflicts.has('openSettings')).toBe(true);
    expect(conflicts.get('openSettings')?.with).toContain('startNewChat');
  });
});
