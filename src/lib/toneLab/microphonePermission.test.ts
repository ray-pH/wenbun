import { describe, expect, it } from 'vitest';
import { microphoneError, microphonePlatform, microphoneUnavailable } from './microphonePermission';

describe('microphone permission guidance', () => {
    it('distinguishes native platforms from browsers, including Android browsers', () => {
        expect(microphonePlatform(false, 'Mozilla/5.0 (Linux; Android 14)')).toBe('web');
        expect(microphonePlatform(true, 'Mozilla/5.0 (Linux; Android 14)')).toBe('android');
        expect(microphonePlatform(true, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('ios');
        expect(microphonePlatform(true, 'Mozilla/5.0 (Windows NT 10.0)')).toBe('windows');
        expect(microphonePlatform(true, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos');
        expect(microphonePlatform(true, 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('native');
    });

    it('explains both the app permission and device-wide switch on Android', () => {
        const text = microphoneError(new DOMException('denied', 'NotAllowedError'), 'android');
        expect(text).toContain('Apps → Wenbun → Permissions → Microphone');
        expect(text).toContain('device-wide microphone access');
        expect(text).not.toContain('browser');
    });

    it('gives browser users site and device privacy guidance', () => {
        const text = microphoneError(new DOMException('denied', 'NotAllowedError'), 'web');
        expect(text).toContain('for this site');
        expect(text).toContain('browser settings');
        expect(text).toContain('device’s microphone privacy');
    });

    it('does not misreport unavailable or disconnected microphones as permission denial', () => {
        expect(microphoneError(new DOMException('', 'NotFoundError'), 'android')).toContain('No microphone');
        expect(microphoneError(new DOMException('', 'NotReadableError'), 'android')).toContain('another app');
        expect(microphoneUnavailable('recording', 'android')).not.toContain('browser');
        expect(microphoneUnavailable('live', 'web')).toContain('HTTPS');
        expect(microphoneError(new Error('unexpected'), 'android')).toBe('unexpected');
    });
});
