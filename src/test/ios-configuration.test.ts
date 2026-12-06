import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../../capacitor.config';

const plist = readFileSync('ios/App/App/Info.plist', 'utf8');
const project = readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8');
const entitlements = readFileSync('ios/App/App/App.entitlements', 'utf8');

describe('configuration iPhone pour les essais', () => {
  for (const key of [
    'NSMicrophoneUsageDescription',
    'NSCameraUsageDescription',
    'NSPhotoLibraryUsageDescription',
  ]) {
    it(`déclare une justification non vide pour ${key}`, () => {
      const values = [...plist.matchAll(new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`, 'g'))];
      expect(values).toHaveLength(1);
      expect(values[0]?.[1]?.trim().length).toBeGreaterThan(0);
    });
  }

  it('aligne Capacitor et les deux configurations de chaque cible iOS', () => {
    expect(config.appId).toBe('fr.strasdrive.ios');
    const ids = [...project.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map(match => match[1]);
    expect(ids.sort()).toEqual([
      'fr.strasdrive.ios', 'fr.strasdrive.ios',
      'fr.strasdrive.ios.StrasDriveLiveActivity', 'fr.strasdrive.ios.StrasDriveLiveActivity',
    ]);
  });

  it('conserve les environnements push Xcode et TestFlight distincts', () => {
    expect(project.match(/STRASDRIVE_APNS_ENVIRONMENT = development;/g)).toHaveLength(1);
    expect(project.match(/STRASDRIVE_APNS_ENVIRONMENT = production;/g)).toHaveLength(1);
    expect(entitlements).toContain('<string>$(STRASDRIVE_APNS_ENVIRONMENT)</string>');
    expect(plist).toMatch(/<key>UIBackgroundModes<\/key>\s*<array>\s*<string>remote-notification<\/string>/);
  });
});