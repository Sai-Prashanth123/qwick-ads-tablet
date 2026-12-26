import { TurboModuleRegistry, type CodegenTypes, type TurboModule } from "react-native";

export type Reply = { status: number; body: string };
export type Info = {
  battery: number; charging: boolean; network: string; online: boolean;
  /** 0 when there is no position yet. */
  lat: number; lng: number; locationAt: number; freeBytes: number;
  /** Within how many metres the position is right. 0 when the tablet does not say. */
  accuracy: number;
  /** denied, off, rough, searching or ok. */
  locationState: string;
};
export type Access = { /** Allowed, exact and switched on. */ location: boolean; locationState: string; overlay: boolean; battery: boolean; notifications: boolean; /** The Home button leads to the ads. */ home: boolean; /** Android itself keeps people in the app. */ full: boolean };
/** tick: every 10 seconds, also in the background. online: the internet is back. place: the first position, a real move, or a new reason why there is none. leave: someone without the PIN tried to get out. progress: name + share downloaded, 0 to 1. */
export type Signal = { type: string; name: string; value: number };

export interface Spec extends TurboModule {
  readonly getConstants: () => { apiUrl: string; appVersion: string; model: string; androidVersion: string };
  readonly onSignal: CodegenTypes.EventEmitter<Signal>;
  info(): Promise<Info>;
  uuid(): string;
  /** POSTs JSON. Rejects only when no answer came. */
  post(url: string, body: string, key: string): Promise<Reply>;
  /** Reads a small text from the panel. Rejects only when no answer came. */
  get(url: string): Promise<Reply>;
  /** Small private files, written as a whole or not at all. An unknown name reads as an empty string. */
  read(name: string): Promise<string>;
  write(name: string, text: string): Promise<void>;
  /** Finished videos on this tablet. */
  videos(): Promise<Array<string>>;
  videoUri(name: string): string;
  /** Downloads a video, carrying on where it stopped. Rejects with a code: OFFLINE, NOT_VIDEO, NO_SPACE, HTTP. */
  /** Gives the size of the file in bytes. */
  download(url: string, name: string): Promise<number>;
  removeVideo(name: string): Promise<void>;
  access(): Promise<Access>;
  askAccess(what: string): Promise<void>;
  /** On: start with the tablet, and come back to the ads by itself. */
  setAlwaysOn(on: boolean): void;
  /** On while the ads are showing: nobody gets out without the PIN. */
  setLocked(on: boolean): void;
  /** Gives up the full lock for good, for example to remove the app. */
  removeLock(): Promise<void>;
  /** Leaves the app and stays away for this long. */
  leaveFor(minutes: number): void;
}
export default TurboModuleRegistry.getEnforcing<Spec>("Qwick");
