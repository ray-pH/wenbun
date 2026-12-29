import { isTauri } from '@tauri-apps/api/core';

export type MicrophonePlatform = 'web' | 'android' | 'ios' | 'windows' | 'macos' | 'native';

export function microphonePlatform(native: boolean, userAgent: string): MicrophonePlatform {
    if (!native) return 'web';
    if (/Android/i.test(userAgent)) return 'android';
    if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
    if (/Windows/i.test(userAgent)) return 'windows';
    if (/Macintosh|Mac OS X/i.test(userAgent)) return 'macos';
    return 'native';
}

export function currentMicrophonePlatform(): MicrophonePlatform {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'web';
    return microphonePlatform(isTauri(), navigator.userAgent);
}

export function microphoneUnavailable(feature: 'recording' | 'live', platform = currentMicrophonePlatform()): string {
    const label = feature === 'live' ? 'Live microphone' : 'Recording';
    return platform === 'web'
        ? `${label} needs HTTPS or localhost and a supported browser.`
        : `${label} is unavailable on this device. Check microphone permissions and update Wenbun and your device.`;
}

export function microphoneError(error: unknown, platform = currentMicrophonePlatform()): string {
    const name = error && typeof error === 'object' && 'name' in error ? error.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        const instructions: Record<MicrophonePlatform, string> = {
            web: 'Allow microphone access for this site in your browser settings, then try again. Check your device’s microphone privacy settings too.',
            android: 'Open Android Settings → Apps → Wenbun → Permissions → Microphone and allow access while using the app. Also check that device-wide microphone access is on in Privacy settings, then try again.',
            ios: 'Open Settings → Privacy & Security → Microphone and allow Wenbun, then try again.',
            windows: 'Open Windows Settings → Privacy & security → Microphone. Turn on microphone access and access for desktop apps, then try again.',
            macos: 'Open System Settings → Privacy & Security → Microphone and allow Wenbun, then try again.',
            native: 'Allow microphone access for Wenbun in your device’s privacy settings, then try again.',
        };
        return `Microphone access was denied. ${instructions[platform]}`;
    }
    if (name === 'NotFoundError') return 'No microphone was found. Connect a microphone and try again.';
    if (name === 'NotReadableError') return 'The microphone could not be opened. Check that it is connected and not in use by another app, then try again.';
    return error instanceof Error ? error.message : String(error);
}
