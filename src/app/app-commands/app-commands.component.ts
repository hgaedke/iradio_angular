import { Component, DestroyRef, inject, OnDestroy, OnInit } from '@angular/core';
import { retry, RetryConfig, Subscription } from 'rxjs';

import { WebSocketService } from './websocket-service';
import { NotificationService } from '../shared/notification-service';
import { AllowedApps } from '../shared/app-common-types.model';
import { AppSelectService } from '../shared/app-select-service';
import { StationSelectService } from '../shared/station-select-service';
import { VolumeSelectService } from '../shared/volume-select-service';
import { MusicControlService } from '../shared/music-control-service';
import { VideoControlService } from '../shared/video-control-service';
import { AppStatus, MusicStatus, VideoStatus } from '../shared/app-status.model';
import { MUSIC_COMMANDS, MusicCommandName, VIDEO_COMMANDS, VideoCommandName } from '../shared/app-commands.model';
import { RADIO_STATIONS1, RADIO_STATIONS2 } from '../shared/app-radio-stations.model';
import { RadioStation } from '../shared/app-radio.model';

/**
 * Receives commands from the command server (see servers/command_server) via websocket
 * and forwards them to the internal apps. Each message is a JSON object containing exactly
 * one command key (plus optional parameters for that command).
 *
 * Supported commands:
 *
 * {
 *   "notification": "This is an example notification.",    -> shows the notification on the screen (NotificationService / NotificationsComponent)
 *   "app": "radio1" | "radio2" | "music" | "video",        -> switches to the given app (AppSelectService / MenuComponent)
 *
 *   -- Radio apps (work only while app "radio1" or "radio2" is active) --
 *     "radio_station": 0..5,                               -> switches the station of the active radio app to the given number
 *     "volume": 0.0 .. 1.0,                                -> sets the volume between 0.0 (quiet) and 1.0 (loud)
 *
 *   -- Music app (works only while app "music" is active) --
 *     "music": "open_folder", "folder": <name> | <index>,  -> enters the given subfolder (only in VIEW_MODE_FOLDER);
 *                                                             <index> refers to status.music.directories
 *     "music": "back",                                     -> goes to the parent folder (same as the back button)
 *     "music": "play_file", "file": <name> | <index>,      -> plays the given file of the current album (only in VIEW_MODE_PLAYBACK);
 *                                                             <index> refers to status.music.files
 *     "music": "play_next_file",                           -> plays the next file of the current album (only in VIEW_MODE_PLAYBACK)
 *     "music": "play_previous_file",                       -> plays the previous file of the current album (only in VIEW_MODE_PLAYBACK)
 *     "music": "play",                                     -> resumes the current song; starts the first file of the album if no song
 *                                                             is loaded (only in VIEW_MODE_PLAYBACK)
 *     "music": "pause",                                    -> pauses the current song (only in VIEW_MODE_PLAYBACK)
 *     "music": "stop",                                     -> pauses the current song and rewinds it to the beginning (only in VIEW_MODE_PLAYBACK)
 *     "music": "forward" [, "seconds": <s>],               -> skips forward in the current song by <s> seconds (default: 10) (only in VIEW_MODE_PLAYBACK)
 *     "music": "rewind" [, "seconds": <s>],                -> skips back in the current song by <s> seconds (default: 10) (only in VIEW_MODE_PLAYBACK)
 *     "music": "scroll_up" | "scroll_down",                -> scrolls the list up / down by roughly one page
 *     "music": "scroll_to", "index": <index>,              -> scrolls the list so that the row with the given index is centered
 *                                                             (rows are the folders in VIEW_MODE_FOLDER, the files in VIEW_MODE_PLAYBACK)
 *     "music": "volume", "level": <volume>                 -> sets the current volume to <volume>, which is a float value in [0.0, 1.0],
 *                                                             where 0.0 is quiet and 1.0 is loud; works only in VIEW_MODE_PLAYBACK
 *
 *   -- Video app (works only while app "video" is active) --
 *   The commands play/pause/stop/forward/rewind/volume act on the "active video": the video started last
 *   (by command or by the user) or selected via "scroll_to"; initially the first video.
 *     "video": "play" [, "file": <name> | <index>],        -> starts the given video and makes it the active video, or resumes
 *                                                             the active video if "file" is omitted; <index> refers to status.video.files.
 *                                                             Starting a video pauses all other videos.
 *     "video": "pause",                                    -> pauses the active video
 *     "video": "stop",                                     -> pauses the active video and rewinds it to the beginning
 *     "video": "forward" [, "seconds": <s>],               -> skips forward in the active video by <s> seconds (default: 10)
 *     "video": "rewind" [, "seconds": <s>],                -> skips back in the active video by <s> seconds (default: 10)
 *     "video": "scroll_up" | "scroll_down",                -> scrolls the video list up / down by roughly one page
 *     "video": "scroll_to", "index": <index>,              -> scrolls to the video with the given index and makes it the active video
 *     "video": "volume", "level": <volume>                 -> sets the current volume to <volume>, which is a float value in [0.0, 1.0],
 *                                                             where 0.0 is quiet and 1.0 is loud
 *
 *   "status": "get",                                       -> request the current status, which will be sent back afterwards
 * }
 *
 * Examples:
 *   {"app": "music"}
 *   {"radio_station": 3}
 *   {"music": "open_folder", "folder": "80er"}
 *   {"music": "play_file", "file": 2}
 *   {"music": "volume", "level": 0.5}
 *   {"video": "play", "file": 0}
 *   {"video": "forward", "seconds": 30}
 *
 * Status message (sent as reply to {"status": "get"}):
 *
 * {
 *   "app": "radio1" | "radio2" | "music" | "video",        -> the currently active app
 *   "radio_station": 0..5,                                 -> only if app radio1 or radio2 is active: current station number of that app
 *   "radio_stations": [                                    -> only if app radio1 or radio2 is active: all stations of that app; the array index
 *     {"name": string, "color": string},                      is the station number (targets for "radio_station"), e.g.
 *     ...                                                     {"name": "NDR 2", "color": "#C0FFC0"}
 *   ],
 *   "music": {                                             -> current (or last) state of app music
 *     "view_mode": "VIEW_MODE_FOLDER" | "VIEW_MODE_PLAYBACK",
 *     "album_name": string,                                -> name of the current folder; "" in the top folder
 *     "current_song_name": string,                         -> file currently played; "" if none
 *     "folder": string,                                    -> current folder relative to the music directory, e.g. "./80er"
 *     "directories": string[],                             -> subfolders of the current folder (targets for "open_folder")
 *     "files": string[],                                   -> files of the current folder (targets for "play_file")
 *     "playing": boolean,                                  -> whether the current song is playing
 *     "current_time": number,                              -> playback position of the current song in seconds
 *     "duration": number,                                  -> duration of the current song in seconds; 0 if unknown or no song loaded
 *     "volume": 0.0 .. 1.0,                                -> volume of the current song (0.0 is quiet, 1.0 is loud), absent if
 *                                                             no song is currently played
 *   },
 *   "video": {                                             -> current (or last) state of app video
 *     "files": string[],                                   -> video files in the displayed order (targets for "play" / "scroll_to")
 *     "active_index": number,                              -> index of the active video; -1 if there are no videos
 *     "active_file": string,                               -> file name of the active video; "" if there are no videos
 *     "playing": boolean,                                  -> whether the active video is playing
 *     "current_time": number,                              -> playback position of the active video in seconds
 *     "duration": number,                                  -> duration of the active video in seconds; 0 if unknown
 *     "volume": 0.0 .. 1.0,                                -> volume of the active video (0.0 is quiet, 1.0 is loud); absent if no
 *                                                             video is active
 *   }
 * }
 *
 * Commands addressed to an app which is not active, as well as invalid commands, are ignored (and logged
 * to the browser console).
 */
@Component({
  selector: 'app-commands',
  imports: [],
  templateUrl: './app-commands.component.html',
  styleUrl: './app-commands.component.css'
})
export class CommandsComponent implements OnInit, OnDestroy {

  destroyRef = inject(DestroyRef);

  private webSocketService = inject(WebSocketService);
  private messagesSubscription!: Subscription;
  private RETRY_CONFIG: RetryConfig = {
    delay: 3000,
  };

  private LOG_PREFIX: string = '[COMMANDS_COMPONENT] ';

  private notificationService = inject(NotificationService);
  private appSelectService = inject(AppSelectService);
  private stationSelectService = inject(StationSelectService);
  private volumeSelectService = inject(VolumeSelectService);
  private musicControlService = inject(MusicControlService);
  private videoControlService = inject(VideoControlService);

  ngOnInit() {
    this.messagesSubscription = this.webSocketService.getMessages().pipe(
      retry(this.RETRY_CONFIG)
    ).subscribe({
      next: (msg) => {
        try {
          console.log(this.LOG_PREFIX + 'Received message:', msg);
          const jsonMessage = JSON.parse(msg);
          if (jsonMessage.notification) { // (suppressing empty string by intent)
            // forward to app-notifications via NotificationService
            const notificationMessage: string = String(jsonMessage.notification);
            this.notificationService.notify(notificationMessage);
          }
          else if (jsonMessage.app) {
            // forward to app-menu via AppSelectService
            const app: AllowedApps = jsonMessage.app;
            this.appSelectService.selectApp(app);
          }
          else if (jsonMessage.radio_station !== undefined) {
            // forward to the active radio app via StationSelectService
            this.forwardStationSelection(jsonMessage.radio_station);
          }
          else if (jsonMessage.volume !== undefined) {
            // forward to the active radio app via StationSelectService
            this.forwardVolumeSelection(jsonMessage.volume);
          }
          else if (jsonMessage.music) {
            // forward to app-music via MusicControlService
            if (MUSIC_COMMANDS.includes(jsonMessage.music)) {
              this.musicControlService.setCommand({
                command: jsonMessage.music as MusicCommandName,
                folder: jsonMessage.folder,
                file: jsonMessage.file,
                index: jsonMessage.index,
                seconds: jsonMessage.seconds,
                level: jsonMessage.level,
              });
            } else {
              console.log(this.LOG_PREFIX + 'Ignoring unknown music command:', jsonMessage.music);
            }
          }
          else if (jsonMessage.video) {
            // forward to app-video via VideoControlService
            if (VIDEO_COMMANDS.includes(jsonMessage.video)) {
              this.videoControlService.setCommand({
                command: jsonMessage.video as VideoCommandName,
                file: jsonMessage.file,
                index: jsonMessage.index,
                seconds: jsonMessage.seconds,
                level: jsonMessage.level
              });
            } else {
              console.log(this.LOG_PREFIX + 'Ignoring unknown video command:', jsonMessage.video);
            }
          }
          else if (jsonMessage.status === 'get') {
            this.sendStatus();
          }
          else {
            console.log(this.LOG_PREFIX + 'Ignoring unknown message:', msg);
          }

        } catch (e) {
          console.error(this.LOG_PREFIX + 'Error processing next value: ' + e);
        }
      },
      error: (err) => {
        console.error(this.LOG_PREFIX + 'Error in communication: ' + err);
      },
      complete: () => {
        console.log(this.LOG_PREFIX + 'WebSocket connection closed.');
      }
    });
  }

  ngOnDestroy() {
    this.messagesSubscription.unsubscribe();
    this.webSocketService.close();
  }

  /**
   * Forwards the station selection to the active radio app; ignored if no radio app is active.
   *
   * @param station Station number (0..5); anything else is ignored.
   */
  private forwardStationSelection(station: unknown) {
    const app = this.appSelectService.getSelectedApp();
    if (app !== 'radio1' && app !== 'radio2') {
      console.log(this.LOG_PREFIX + 'Ignoring radio_station, because no radio app is active.');
      return;
    }
    if (typeof station !== 'number' || !Number.isInteger(station)) {
      console.log(this.LOG_PREFIX + 'Ignoring invalid radio_station:', station);
      return;
    }
    this.stationSelectService.selectStation(app, station);
  }

  /**
   * Forwards the volume selection to the active radio app; ignored if no radio app is active.
   *
   * @param volume Volume in [0.0, 1.0], where 0.0 is quit and 1.0 is loud; anything else is clamped.
   */
  private forwardVolumeSelection(volume: unknown) {
    const app = this.appSelectService.getSelectedApp();
    if (app !== 'radio1' && app !== 'radio2') {
      console.log(this.LOG_PREFIX + 'Ignoring volume, because no radio app is active.');
      return;
    }
    if (typeof volume !== 'number') {
      console.log(this.LOG_PREFIX + 'Ignoring invalid volume:', volume);
      return;
    }
    this.volumeSelectService.selectVolume(app, volume);
  }

  /**
   * Sends the full status of all apps to the command server.
   * Apps which have not been active yet are reported with default values: we need to send
   * a full status always (for the sake of Android apps on attached mobile devices using
   * "Json.decodeFromString<IRStatus>").
   */
  private sendStatus() {
    const app: AllowedApps = this.appSelectService.getSelectedApp() ?? "radio1";
    const music: MusicStatus = this.musicControlService.getStatus() ?? {
      view_mode: "VIEW_MODE_FOLDER",
      album_name: "",
      current_song_name: "",
      folder: ".",
      directories: [],
      files: [],
      playing: false,
      current_time: 0,
      duration: 0,
      volume: 0.0,
    };
    const video: VideoStatus = this.videoControlService.getStatus() ?? {
      files: [],
      active_index: -1,
      active_file: "",
      playing: false,
      current_time: 0,
      duration: 0,
      volume: 0.0,
    };
    const status: AppStatus = {
      app,
      music,
      video,
    };
    if (app === 'radio1' || app === 'radio2') {
      // report the current station and all stations of the active radio app
      const stations: RadioStation[] = (app === 'radio1') ? RADIO_STATIONS1 : RADIO_STATIONS2;
      const stationNumber: number = this.stationSelectService.getSelectedRadioStation(app) ?? 0;
      status.radio_station = stationNumber;
      status.radio_stations = stations.map(station => ({ name: station.displayName, color: station.color }));
    }
    const strStatus = JSON.stringify(status);
    console.log(this.LOG_PREFIX + 'Sending status message:', strStatus);
    this.webSocketService.send(strStatus);
  }

}
