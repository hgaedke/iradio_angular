import { Component, DestroyRef, ElementRef, inject, Input, OnInit, QueryList, ViewChild, ViewChildren } from '@angular/core';
import { MediaServerAccessService } from '../shared/app-music.media-server-access.service';
import { VideoFolderContents } from './app-video.model';
import { VideoControlService } from '../shared/video-control-service';
import { VideoCommand } from '../shared/app-commands.model';
import { VideoStatus } from '../shared/app-status.model';

@Component({
  selector: 'app-video',
  templateUrl: './app-video.component.html',
  styleUrl: './app-video.component.css'
})
export class VideoComponent implements OnInit {
  @Input({required: true}) title!: string;

  private DEFAULT_SEEK_SECONDS: number = 10;  // default offset for forward / rewind commands
  private SCROLL_PAGE_FACTOR: number = 0.8;   // scroll_up / scroll_down commands scroll by 80 % of the visible height

  private mediaServerAccessService = inject(MediaServerAccessService);
  folderContents: VideoFolderContents = {
    files: [],
  };
  private destroyRef = inject(DestroyRef);

  @ViewChild('container') container!: ElementRef<HTMLDivElement>;
  @ViewChildren('videoElement') videoElements!: QueryList<ElementRef<HTMLVideoElement>>;

  // Index of the video controlled by commands: the video started last (by command or by the user)
  // or the video selected via scroll_to.
  private activeIndex: number = 0;

  private videoControlService = inject(VideoControlService);

  private LOG_PREFIX: string = '[VIDEO_COMPONENT] ';

  ngOnInit() {
    this.readAndProcessFolderContents();

    const commandSubscription = this.videoControlService.command$.subscribe({
      next: (command) => {
        try {
          console.log(this.LOG_PREFIX + 'Received message:', command);
          this.processCommand(command);
        } catch (e) {
          console.error(this.LOG_PREFIX + 'Error processing next value from VideoControlService: ' + e);
        }
      },
      error: (err) => {
        console.error(this.LOG_PREFIX + 'Error in communication with VideoControlService: ' + err);
      },
      complete: () => {
        console.log(this.LOG_PREFIX + 'VideoControlService closed.');
      }
    });

    this.videoControlService.registerStatusProvider(() => this.getStatus());

    this.destroyRef.onDestroy(() => {
      commandSubscription.unsubscribe();
      this.videoControlService.unregisterStatusProvider();
    });
  }

  readAndProcessFolderContents() {
    const subscription = this.mediaServerAccessService.getVideoFolderContents()
      .subscribe((folderContents) => {
        this.folderContents = {
          files: folderContents.files,
        };
        // sort the files in reverse order, so that the newest file will be presented first
        this.folderContents.files.sort();
        this.folderContents.files.reverse();
        this.activeIndex = 0;
      });

      this.destroyRef.onDestroy(() => {
        subscription.unsubscribe();
      });
  }

  /**
   * @param fileName
   * @returns The file stream URL for fileName.
   */
  getVideoFileStreamURL(fileName: string) {
    return this.mediaServerAccessService.getVideoFileStreamURL(fileName);
  }

  /**
   * Called when a video starts playing (by command or by the user via the media controls):
   * makes it the active video and pauses all other videos.
   *
   * @param index
   */
  onVideoPlay(index: number) {
    this.activeIndex = index;
    this.videoElements.forEach((videoElement, i) => {
      if (i !== index && !videoElement.nativeElement.paused) {
        videoElement.nativeElement.pause();
      }
    });
  }

  /**
   * Executes a command received via VideoControlService (see CommandsComponent).
   *
   * @param cmd
   */
  processCommand(cmd: VideoCommand) {
    switch (cmd.command) {
      case 'play': {
        let index = this.activeIndex;
        if (cmd.file !== undefined) {
          const resolvedIndex = this.resolveIndex(cmd.file);
          if (resolvedIndex === undefined) {
            console.log(this.LOG_PREFIX + 'Ignoring command play, unknown file:', cmd.file);
            return;
          }
          index = resolvedIndex;
        }
        const video = this.getVideo(index);
        if (!video) {
          console.log(this.LOG_PREFIX + 'Ignoring command play, no video available.');
          return;
        }
        this.activeIndex = index;
        this.scrollToVideo(index);
        video.play().catch((e) => console.error(this.LOG_PREFIX + 'Error starting video playback: ' + e));
        break;
      }

      case 'pause':
        this.getVideo(this.activeIndex)?.pause();
        break;

      case 'stop': {
        const video = this.getVideo(this.activeIndex);
        if (video) {
          video.pause();
          video.currentTime = 0;
        }
        break;
      }

      case 'forward':
      case 'rewind': {
        const video = this.getVideo(this.activeIndex);
        if (!video) {
          return;
        }
        const seconds = (typeof cmd.seconds === 'number' && cmd.seconds > 0) ? cmd.seconds : this.DEFAULT_SEEK_SECONDS;
        let newTime = video.currentTime + ((cmd.command === 'forward') ? seconds : -seconds);
        if (isFinite(video.duration)) {
          newTime = Math.min(newTime, video.duration);
        }
        video.currentTime = Math.max(0, newTime);
        break;
      }

      case 'scroll_up':
        this.scrollByPage(-1);
        break;

      case 'scroll_down':
        this.scrollByPage(1);
        break;

      case 'scroll_to': {
        const index = (cmd.index !== undefined) ? this.resolveIndex(cmd.index) : undefined;
        if (index === undefined) {
          console.log(this.LOG_PREFIX + 'Ignoring command scroll_to, invalid index:', cmd.index);
          return;
        }
        this.activeIndex = index;
        this.scrollToVideo(index);
        break;
      }

      case 'volume': {
        const level = (cmd.level !== undefined) ? this.resolveLevel(cmd.level) : undefined;
        if (level === undefined) {
          console.log(this.LOG_PREFIX + 'Ignoring command volume, invalid level:', cmd.level);
          return;
        }
        this.setVolume(level);
      }
    }
  }

  /**
   * @returns The current status, e.g. the active video and its playback position.
   */
  getStatus(): VideoStatus {
    const files = [...this.folderContents.files];
    const video = this.getVideo(this.activeIndex);
    return {
      files,
      active_index: (files.length > 0) ? this.activeIndex : -1,
      active_file: files[this.activeIndex] ?? '',
      playing: video ? (!video.paused && !video.ended) : false,
      current_time: video ? video.currentTime : 0,
      duration: (video && isFinite(video.duration)) ? video.duration : 0,
      volume: video ? video.volume : 0.0,
    };
  }

  /**
   * @param file File name or index.
   * @returns The index of the video in the list; undefined if there is no such video.
   */
  private resolveIndex(file: string | number): number | undefined {
    const files = this.folderContents.files;
    if (typeof file === 'number') {
      return (Number.isInteger(file) && file >= 0 && file < files.length) ? file : undefined;
    }
    const index = files.indexOf(file);
    return (index >= 0) ? index : undefined;
  }

  /**
   * @param level Volume level.
   * @returns The level in [0.0, 1.0], undefined if value is inappropriate.
   */
  private resolveLevel(level: string | number): number | undefined {
    const levelAsNumber: number = Number(level);
    if (isNaN(levelAsNumber)) {
      console.log(this.LOG_PREFIX + 'Ignoring invalid volume level', level);
    }
    if (levelAsNumber < 0.0) {
      console.log(this.LOG_PREFIX + 'Clamping level', levelAsNumber , 'to 0.0');
      return 0.0;
    }
    if (levelAsNumber > 1.0) {
      console.log(this.LOG_PREFIX + 'Clamping level', levelAsNumber , 'to 1.0');
      return 1.0;
    }
    return levelAsNumber;
  }

  /**
   * @param index
   * @returns The video element at the given list index; undefined if there is none.
   */
  private getVideo(index: number): HTMLVideoElement | undefined {
    return this.videoElements?.get(index)?.nativeElement;
  }

  private scrollToVideo(index: number) {
    this.getVideo(index)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /**
   * Scrolls the video list by roughly one page.
   *
   * @param direction -1: up; 1: down
   */
  private scrollByPage(direction: -1 | 1) {
    const containerDiv = this.container.nativeElement;
    containerDiv.scrollBy({ top: direction * containerDiv.clientHeight * this.SCROLL_PAGE_FACTOR, behavior: 'smooth' });
  }

  /**
   * Sets the volume of the active video to level.
   * 
   * @param level volume level in [0.0, 1.0]
   */
  private setVolume(level: number) {
    if (this.getVideo(this.activeIndex) !== undefined) {
      this.getVideo(this.activeIndex)!.volume = level;
    }
  }

}
