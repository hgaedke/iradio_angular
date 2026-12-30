import { AllowedApps } from "./app-common-types.model";

export type AppStatus = {
  app: AllowedApps | undefined;
  radio_station?: number;                 // only if a radio app is active: station number (0..5) of that radio app
  radio_stations?: RadioStationStatus[]; // only if a radio app is active: all stations of that radio app, index = station number
  music: MusicStatus | undefined;
  video: VideoStatus | undefined;
}

export type RadioStationStatus = {
  name: string;  // display name, e.g. "NDR 2"
  color: string; // background color of the station button, e.g. "#C0FFC0"
}

export type MusicStatus = {
  view_mode: "VIEW_MODE_FOLDER" | "VIEW_MODE_PLAYBACK" | undefined;
  album_name: string | undefined;
  current_song_name: string | undefined;
  folder: string | undefined;      // currently shown folder, relative to the music directory, e.g. "./80er"
  directories: string[];           // subfolders of the current folder (shown in VIEW_MODE_FOLDER)
  files: string[];                 // files of the current folder (shown in VIEW_MODE_PLAYBACK)
  playing: boolean;                // whether the current song is currently playing
  current_time: number;            // playback position of the current song in s
  duration: number;                // duration of the current song in s; 0 if not yet known or no song loaded
  volume: number;                  // volume level of the current song in [0.0, 1.0], where 0.0 is quiet and 1.0 is loud;
                                   // 0.0 if no song is played
}

export type MusicPlaybackStatus = Pick<MusicStatus, 'playing' | 'current_time' | 'duration' | 'volume'>;

export type VideoStatus = {
  files: string[];      // video files in the displayed order
  active_index: number; // index of the active video in files; -1 if there is no video
  active_file: string;  // file name of the active video; '' if there is no video
  playing: boolean;     // whether the active video is currently playing
  current_time: number; // playback position of the active video in s
  duration: number;     // duration of the active video in s; 0 if not yet known
  volume: number;       // volume level of the active video in [0.0, 1.0], where 0.0 is quiet and 1.0 is loud; 0.0 if no video is active
}
