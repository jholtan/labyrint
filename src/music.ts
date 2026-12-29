const DEFAULT_VOLUME = 0.4;
const VOLUME_KEY = "labyrint.volume";
const MUTED_KEY = "labyrint.muted";

const files = import.meta.glob<string>("../music/*.mp3", { eager: true, query: "?url", import: "default" });

const tracks = Object.entries(files).map(([path, url]) => ({
  title: path.slice(path.lastIndexOf("/") + 1, -".mp3".length),
  url,
}));

/** Plays every track in the music folder in turn, and remembers volume and mute between visits. */
export class MusicPlayer {
  private readonly audio = new Audio();
  private track = 0;
  private started = false;

  constructor(private readonly onChange: () => void) {
    const saved = localStorage.getItem(VOLUME_KEY);
    const volume = saved === null ? NaN : Number(saved);
    this.audio.preload = "none";
    this.audio.volume = volume >= 0 && volume <= 1 ? volume : DEFAULT_VOLUME;
    this.audio.muted = localStorage.getItem(MUTED_KEY) === "true";
    this.load(0);
    this.audio.addEventListener("ended", () => this.next());
    for (const type of ["play", "pause", "volumechange"]) this.audio.addEventListener(type, onChange);
  }

  get title(): string {
    return tracks[this.track]?.title ?? "Ingen musikk";
  }

  get playing(): boolean {
    return !this.audio.paused;
  }

  get volume(): number {
    return this.audio.volume;
  }

  get muted(): boolean {
    return this.audio.muted;
  }

  /** Starts the music the first time it is called, so a later pause is respected. */
  start(): void {
    if (!this.started) this.play();
  }

  togglePlay(): void {
    if (this.playing) this.audio.pause();
    else this.play();
  }

  next(): void {
    this.load((this.track + 1) % tracks.length);
    this.play();
  }

  /** Changing the volume also turns the sound back on. */
  setVolume(volume: number): void {
    this.audio.volume = volume;
    localStorage.setItem(VOLUME_KEY, String(volume));
    this.setMuted(false);
  }

  toggleMute(): void {
    this.setMuted(!this.muted);
  }

  private setMuted(muted: boolean): void {
    this.audio.muted = muted;
    localStorage.setItem(MUTED_KEY, String(muted));
  }

  private load(track: number): void {
    this.track = track;
    const url = tracks[track]?.url;
    if (url) this.audio.src = url;
  }

  private play(): void {
    if (tracks.length === 0) return;
    this.started = true;
    // Rejected when the browser blocks playback or another track is loaded; the buttons show the actual state.
    this.audio.play().catch(this.onChange);
  }
}
