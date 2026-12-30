/**
 * Types for the commands which are forwarded from CommandsComponent to the
 * internal apps. See CommandsComponent for the message format on the websocket.
 */

export const MUSIC_COMMANDS = [
  'open_folder',        // param folder: enter the given subfolder (folder view only)
  'back',               // go to the parent folder
  'play_file',          // param file: play the given file (playback view only)
  'play_next_file',     // play the next file of the current album (playback view only)
  'play_previous_file', // play the previous file of the current album (playback view only)
  'play',               // resume the current song, or start the first file if none is loaded (playback view only)
  'pause',              // pause the current song (playback view only)
  'stop',               // pause the current song and rewind it to the beginning (playback view only)
  'forward',            // optional param seconds (default 10): skip forward in the current song (playback view only)
  'rewind',             // optional param seconds (default 10): skip back in the current song (playback view only)
  'scroll_up',          // scroll the list up by roughly one page
  'scroll_down',        // scroll the list down by roughly one page
  'scroll_to',          // param index: center the list entry with the given index
  'volume',             // set volume
] as const;
export type MusicCommandName = typeof MUSIC_COMMANDS[number];

export type MusicCommand = {
  command: MusicCommandName;
  folder?: string | number; // folder name or index in the list of folders
  file?: string | number;   // file name or index in the list of files
  index?: number;           // list row index
  seconds?: number;         // seek offset for forward / rewind
  level?: number;           // target volume level in [0.0, 1.0], where 0.0 is quiet and 1.0 is loud
};

export const VIDEO_COMMANDS = [
  'play',        // optional param file: start the given video, or resume the active video
  'pause',       // pause the active video
  'stop',        // pause the active video and rewind it to the beginning
  'forward',     // optional param seconds (default 10): skip forward in the active video
  'rewind',      // optional param seconds (default 10): skip back in the active video
  'scroll_up',   // scroll the list up by roughly one page
  'scroll_down', // scroll the list down by roughly one page
  'scroll_to',   // param index: scroll to the video with the given index and make it the active video
  'volume',      // set volume
] as const;
export type VideoCommandName = typeof VIDEO_COMMANDS[number];

export type VideoCommand = {
  command: VideoCommandName;
  file?: string | number; // file name or index in the list of videos
  index?: number;         // list index
  seconds?: number;       // seek offset for forward / rewind
  level?: number;        // target volume level in [0.0, 1.0], where 0.0 is quiet and 1.0 is loud
};
