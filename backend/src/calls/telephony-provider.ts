import { randomUUID } from 'node:crypto';

export const TELEPHONY_PROVIDER = Symbol('TELEPHONY_PROVIDER');

export interface TelephonyProvider {
  startCall(destination: string): Promise<{ providerCallId: string }>;
  endCall(providerCallId: string): Promise<void>;
  getRecordingPlaybackUrl(storageUri: string): Promise<string | null>;
}

export class MockTelephonyProvider implements TelephonyProvider {
  private readonly activeCalls = new Map<string, string>();

  async startCall(destination: string): Promise<{ providerCallId: string }> {
    const providerCallId = `mock-${randomUUID()}`;
    this.activeCalls.set(providerCallId, destination);
    return { providerCallId };
  }

  async endCall(providerCallId: string): Promise<void> {
    this.activeCalls.delete(providerCallId);
  }

  async getRecordingPlaybackUrl(storageUri: string): Promise<string | null> {
    let url: URL;
    try {
      url = new URL(storageUri);
    } catch {
      return null;
    }
    return url.protocol === 'https:' ? url.toString() : null;
  }
}
