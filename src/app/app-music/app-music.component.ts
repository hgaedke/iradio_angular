import { afterRender, ChangeDetectorRef, Component, computed, DestroyRef, effect, ElementRef, inject, Input, OnInit, signal, ViewChild } from '@angular/core';
import { MusicFolderContents, ViewMode } from './app-music.model';
import { MediaServerAccessService } from '../shared/app-music.media-server-access.service';
import { MusicControlService } from '../shared/music-control-service';
import { Subscription } from 'rxjs/internal/Subscription';
import { MusicCommand } from '../shared/app-commands.model';
import { MusicPlaybackStatus } from '../shared/app-status.model';

// Workaround: found no other possibility to access the musicComponent inside playNextFile().
let musicComponent: MusicComponent | undefined = undefined;

@Component({
  selector: 'app-music',
  imports: [],
  templateUrl: './app-music.component.html',
  styleUrl: './app-music.component.css',
})
export class MusicComponent implements OnInit {
  @Input({required: true}) title!: string;

  private FIRST_BACKGROUND_COLOR: string = '#FFC0C0';
  private SECOND_BACKGROUND_COLOR: string = '#C0C0FF';
  private DEFAULT_SEEK_SECONDS: number = 10; // default offset for forward / rewind commands
  private SCROLL_PAGE_FACTOR: number = 0.8; // scroll_up / scroll_down commands scroll by 80 % of the visible list height

  ViewMode = ViewMode; // necessary to access ViewMode from template

  private mediaServerAccessService = inject(MediaServerAccessService);
  private destroyRef = inject(DestroyRef);
  private changeDetectorRef = inject(ChangeDetectorRef); // Workaround: needed for manual re-render after altering
                                                         // currentSongName in onSelectPlayableFile()

  private relativeDirectory = signal<string>('.'); // change of relativeDirectory triggers updates of remaining properties once HTTP request is done
  folderContents: MusicFolderContents = {
    directories: [],
    files: [],
  };
  viewMode: ViewMode = ViewMode.VIEW_MODE_FOLDER;
  showBackButton: boolean = false;
  albumName: string = '';

  private enableAutoStart = false; // used to defer the music autostart until after the next render

  private selectedDirectoriesStack: string[] = []; // ["bla1",  "bla2",  "bla3"]
                                                   //  (level0) (level1) (level2)
  private enterAction: 'FORWARD' | 'BACK' | undefined = undefined; // 'FORWARD': enter subdirectory; 'BACK': leave subdirectory
  private enterActionDeferred: 'FORWARD' | 'BACK' | undefined = 'FORWARD'; // Defer the enterAction, because we need to wait
                                                                           // for the data before we can scroll.
                                                                           // Initially set to 'FORWARD' because initially
                                                                           // in the top directory we scroll to position 0.

  private currentSongName: string = 'undefined'; // currently played song name

  @ViewChild('audioElement') audioElement!: ElementRef; // uses the HTMLAudioElement declared in the HTML template for playback

  private musicControlService = inject(MusicControlService);
  private musicControlSubscription! : Subscription;

  private LOG_PREFIX: string = '[MUSIC_COMPONENT] ';

  /**
   * Makes sure that the page is updated when the HTTP request for folderContents is complete.
   */
  constructor() {
    musicComponent = this;

    effect(() => {
      // (Done like this and not via computed(), because asynchronous HTTP request is involved.)
      this.readAndProcessFolderContents();
    });

    afterRender(() => {
      // Cannot directly call onSelectPlayableFile from updateViewMode, because the element reference
      // to the audio element is not yet ready at that time.
      if (this.enableAutoStart) {
        this.enableAutoStart = false;
        this.onSelectPlayableFile(this.folderContents.files[0]);
      }

      if (this.enterAction) {
        // Defer the enterAction, because we need to wait for the data before we can scroll.
        // This here is executed only after the data is available.
        if (this.enterAction === 'FORWARD') {
          this.updateScrollPosition(0);
        } else if (this.enterAction === 'BACK') {
          const selectedRowName = this.selectedDirectoriesStack.pop();
          if (selectedRowName) {
            this.updateScrollPosition(this.getIndex(selectedRowName, this.folderContents.directories));
          }
        }
        this.enterAction = undefined;
      }
    });

    this.musicControlService.registerPlaybackStatusProvider(() => this.getPlaybackStatus());

    this.destroyRef.onDestroy(() => {
      this.stopPlayback();
      this.musicControlService.unregisterPlaybackStatusProvider();
    });
  }

  /**
   * @returns The current playback status of the audio element, e.g. the playback position.
   */
  private getPlaybackStatus(): MusicPlaybackStatus {
    const audio = this.getLoadedAudio();
    return {
      playing: audio ? (!audio.paused && !audio.ended) : false,
      current_time: audio ? audio.currentTime : 0,
      duration: (audio && isFinite(audio.duration)) ? audio.duration : 0,
      volume: audio ? audio.volume : 0.0,
    };
  }

  ngOnInit() {
    this.musicControlSubscription = this.musicControlService.command$.subscribe({
      next: (command) => {
        try {
          console.log(this.LOG_PREFIX + 'Received message:', command);
          this.processCommand(command);

        } catch (e) {
          console.error(this.LOG_PREFIX + 'Error processing next value from MusicControlService: ' + e);
        }
      },
      error: (err) => {
        console.error(this.LOG_PREFIX + 'Error in communication with MusicControlService: ' + err);
      },
      complete: () => {
        console.log(this.LOG_PREFIX + 'MusicControlService closed.');
      }
    });

    this.destroyRef.onDestroy(() => {
      this.musicControlSubscription.unsubscribe();
    });
  }

  /**
   * Executes a command received via MusicControlService (see CommandsComponent).
   *
   * @param cmd
   */
  processCommand(cmd: MusicCommand) {
    switch (cmd.command) {
      case 'open_folder': {
        if (this.viewMode !== ViewMode.VIEW_MODE_FOLDER) {
          console.log(this.LOG_PREFIX + 'Ignoring command open_folder, because not in folder mode.');
          return;
        }
        const folder = this.resolveEntry(cmd.folder, this.folderContents.directories);
        if (folder === undefined) {
          console.log(this.LOG_PREFIX + 'Ignoring command open_folder, unknown folder:', cmd.folder);
          return;
        }
        this.onSelectSubdirectory(folder);
        break;
      }

      case 'back':
        if (this.relativeDirectory() === '.') {
          console.log(this.LOG_PREFIX + 'Ignoring command back, because already in top folder.');
          return;
        }
        this.onClickBackButton();
        break;

      case 'play_file': {
        if (!this.isPlaybackPossible(cmd.command)) {
          return;
        }
        const file = this.resolveEntry(cmd.file, this.folderContents.files);
        if (file === undefined) {
          console.log(this.LOG_PREFIX + 'Ignoring command play_file, unknown file:', cmd.file);
          return;
        }
        this.onSelectPlayableFile(file);
        break;
      }

      case 'play_next_file':
        if (this.isPlaybackPossible(cmd.command)) {
          this.playNextFile();
        }
        break;

      case 'play_previous_file':
        if (this.isPlaybackPossible(cmd.command)) {
          this.playPreviousFile();
        }
        break;

      case 'play': {
        if (!this.isPlaybackPossible(cmd.command)) {
          return;
        }
        const audio = this.getLoadedAudio();
        if (audio) {
          audio.play().catch((e) => console.error(this.LOG_PREFIX + 'Error resuming playback: ' + e));
        } else {
          this.onSelectPlayableFile(this.folderContents.files[0]);
        }
        break;
      }

      case 'pause':
        this.getLoadedAudio(cmd.command)?.pause();
        break;

      case 'stop': {
        const audio = this.getLoadedAudio(cmd.command);
        if (audio) {
          audio.pause();
          audio.currentTime = 0;
        }
        break;
      }

      case 'forward':
      case 'rewind': {
        const audio = this.getLoadedAudio(cmd.command);
        if (!audio) {
          return;
        }
        const seconds = (typeof cmd.seconds === 'number' && cmd.seconds > 0) ? cmd.seconds : this.DEFAULT_SEEK_SECONDS;
        let newTime = audio.currentTime + ((cmd.command === 'forward') ? seconds : -seconds);
        if (isFinite(audio.duration)) {
          newTime = Math.min(newTime, audio.duration);
        }
        audio.currentTime = Math.max(0, newTime);
        break;
      }

      case 'scroll_up':
        this.scrollListByPage(-1);
        break;

      case 'scroll_down':
        this.scrollListByPage(1);
        break;

      case 'scroll_to': {
        const rowCount = this.getCurrentRows().length;
        if (cmd.index === undefined || !Number.isInteger(cmd.index) || cmd.index < 0 || cmd.index >= rowCount) {
          console.log(this.LOG_PREFIX + 'Ignoring command scroll_to, invalid index:', cmd.index);
          return;
        }
        this.updateScrollPosition(cmd.index);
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
   * @param commandName Used for logging only.
   * @returns true if in playback mode and there is at least one file to play.
   */
  private isPlaybackPossible(commandName: string): boolean {
    if (this.viewMode !== ViewMode.VIEW_MODE_PLAYBACK || this.folderContents.files.length === 0) {
      console.log(this.LOG_PREFIX + 'Ignoring command %s, because not in playback mode.', commandName);
      return false;
    }
    return true;
  }

  /**
   * @param commandName If given, a log message is written if no song is loaded (used for logging only).
   * @returns The audio element, if it exists (i.e. in playback mode) and a song has been loaded into it; undefined otherwise.
   */
  private getLoadedAudio(commandName?: string): HTMLAudioElement | undefined {
    const audio: HTMLAudioElement | undefined = this.audioElement?.nativeElement;
    if (!audio || !audio.src) {
      if (commandName) {
        console.log(this.LOG_PREFIX + 'Ignoring command %s, because no song is loaded.', commandName);
      }
      return undefined;
    }
    return audio;
  }

  /**
   * @param entry Entry name or index.
   * @param entries
   * @returns The entry name, if entry is contained in entries (by name) or is a valid index; undefined otherwise.
   */
  private resolveEntry(entry: string | number | undefined, entries: string[]): string | undefined {
    if (typeof entry === 'number') {
      return (Number.isInteger(entry) && entry >= 0 && entry < entries.length) ? entries[entry] : undefined;
    }
    if (typeof entry === 'string' && entries.includes(entry)) {
      return entry;
    }
    return undefined;
  }

  /**
   * @returns The entries currently shown in the list (folders in folder mode, files in playback mode).
   */
  private getCurrentRows(): string[] {
    return (this.viewMode === ViewMode.VIEW_MODE_FOLDER) ? this.folderContents.directories : this.folderContents.files;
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
   * Scrolls the list by roughly one page.
   *
   * @param direction -1: up; 1: down
   */
  scrollListByPage(direction: -1 | 1) {
    const listDiv = document.getElementById('list');
    if (listDiv) {
      listDiv.scrollBy({ top: direction * listDiv.clientHeight * this.SCROLL_PAGE_FACTOR, behavior: 'smooth' });
    }
  }

  /**
   * Gets the folder contents of this.relativeDirectory by sending a HTTP get request.
   * Then, sets the viewMode depending on the results.
   */
  readAndProcessFolderContents() {
    const subscription = this.mediaServerAccessService.getMusicFolderContents(this.relativeDirectory())
    .subscribe((folderContents) => {
      this.folderContents = {
        directories : folderContents.directories,
        files: folderContents.files,
      };
      this.musicControlService.setFolderContents(this.relativeDirectory(), this.folderContents);
      this.updateViewMode();
      this.updateBackButtonVisibility();
      this.updateAlbumName();
    });

    this.destroyRef.onDestroy(() => {
      subscription.unsubscribe();
    });
  }

  /**
   * @param folderContents
   * @returns The viewMode, derived from the given folderContents:
   *          If there is at least 1 directory, view mode is VIEW_MODE_FOLDER,
   *          VIEW_MODE_PLAYBACK otherwise.
   */
  computeViewMode(folderContents: MusicFolderContents): ViewMode {
    if (folderContents.directories.length > 0) {
      return ViewMode.VIEW_MODE_FOLDER;
    } else {
      return ViewMode.VIEW_MODE_PLAYBACK;
    }
  }

  /**
   * Sets the viewMode, depending on this.directories:
   * If there is at least 1 directory, set view mode
   * to folder; playback view mode otherwise.
   */
  updateViewMode() {
    this.viewMode = this.computeViewMode(this.folderContents);
    this.musicControlService.setViewMode(this.viewMode);

    // autostart playback on enter playback mode
    if (this.viewMode === ViewMode.VIEW_MODE_PLAYBACK && this.folderContents.files.length > 0) {
      // Via enableAutoStart we delay the autostart until after the next render to make
      // sure that the audio element reference is accessible on the onSelectPlayableFile call.
      this.enableAutoStart = true;
    }

    if (this.folderContents.files.length > 0 || this.folderContents.directories.length > 0) {
      // Data is available now => execute the deferred action.
      if (this.enterActionDeferred) {
        this.enterAction = this.enterActionDeferred;
        this.enterActionDeferred = undefined;
      }
    }
  }

  /**
   * Sets the back button visibility, depending on the view mode:
   * In folder view mode, show the back button for all folders except ".".
   * In playback view mode, always show the back button.
   */
  updateBackButtonVisibility() {
    if (this.computeViewMode(this.folderContents) === ViewMode.VIEW_MODE_FOLDER) {
      if (this.relativeDirectory() === '.') {
        this.showBackButton = false;
      } else {
        this.showBackButton = true;
      }
    } else {
      this.showBackButton = true;
    }
  }

  /**
   * Updates this.albumName according to the last selected subdirectory.
   */
  updateAlbumName() {
    const indexSlash = this.relativeDirectory().lastIndexOf('/');
    if (indexSlash < 0 || indexSlash >= this.relativeDirectory().length) {
      this.albumName = '';
    } else {
      this.albumName = this.relativeDirectory().substring(indexSlash + 1, this.relativeDirectory().length);
    }
    this.musicControlService.setAlbumName(this.albumName);
  }

  /**
   * Scrolls the list container so that the entry with the given row number (targetRowNumber) is
   * centered inside the list container.
   * 
   * @param targetRowNumber
   */
  updateScrollPosition(targetRowNumber: number) {
    let listDiv = document.getElementById('list')!;
    const firstRowDiv = document.getElementById(this.getRowId(0))!;
    const targetRow = document.getElementById(this.getRowId(targetRowNumber))!;
    
    // absolute y pos of first row
    const y0 = firstRowDiv.offsetTop;
    
    // relative y pos of current row
    let yTargetRel = targetRow.offsetTop - y0;

    // subtract half of the shown list div height to _center_ the target row (instead having it at the top)
    yTargetRel -= listDiv.clientHeight / 2;

    // scroll to the center of the row, not the top of it
    yTargetRel += targetRow.clientHeight / 2;

    // scroll
    listDiv.scrollTop = yTargetRel;
  }

  /**
   * @param firstColor
   * @returns this.FIRST_BACKGROUND_COLOR if firstColor is true; this.SECOND_BACKGROUND_COLOR otherwise.
   */
  getBackgroundColor(firstColor: boolean): string {
    if (firstColor) {
      return this.FIRST_BACKGROUND_COLOR;
    } else {
      return this.SECOND_BACKGROUND_COLOR;
    }
  }

  /**
   * @param rowNumber 
   * @returns An ID computed from rowNumber.
   */
  getRowId(rowNumber: number) {
    return 'row_id_' + String(rowNumber);
  }

  /**
   * Enters subdir, i.e. shows the contents of that subdirectory.
   * 
   * @param subdir 
   */
  onSelectSubdirectory(subdir: string) {
    this.relativeDirectory.set(this.relativeDirectory() + '/' + subdir);

    this.enterAction = 'FORWARD';
    this.selectedDirectoriesStack.push(subdir);
  }

  /**
   * Stops the current audio playback.
   */
  stopPlayback() {
    this.audioElement?.nativeElement.pause(); // ? in case this function was called in folder view mode
    this.audioElement?.nativeElement.removeEventListener('ended', this.playNextFile);
  }

  /**
   * Sets the volume of the currently payed song to level.
   * 
   * @param level volume level in [0.0, 1.0]
   */
  private setVolume(level: number) {
    if (this.audioElement !== undefined) {
      this.audioElement!.nativeElement.volume = level;
    }
  }

  /**
   * Starts the playback of the file given via fileName.
   * 
   * @param fileName 
   */
  onSelectPlayableFile(fileName: string) {
    this.stopPlayback();
    
    this.audioElement.nativeElement.src = this.mediaServerAccessService.getMusicFileStreamURL(this.relativeDirectory() + '/' + fileName);
    this.audioElement.nativeElement.load();
    this.audioElement.nativeElement.play();

    this.updateScrollPosition(this.getIndex(fileName, this.folderContents.files));

    this.currentSongName = fileName;
    this.musicControlService.setCurrentSongName(this.currentSongName);
    // Need to trigger rendering manually, because a change of currentSongName does not
    // always automatically trigger re-render :-(
    this.changeDetectorRef.detectChanges();

    // make sure that the next song is played once the current song ends
    this.audioElement?.nativeElement.addEventListener('ended', this.playNextFile);
  }

  /**
   * Executed if a file has been played until its end.
   * Starts playing the next file in the list.
   */
  playNextFile() {
    const indexOfCurrentSong = musicComponent!.getIndex(musicComponent!.currentSongName, musicComponent!.folderContents.files);
    const indexOfNextSong = (indexOfCurrentSong + 1) % musicComponent!.folderContents.files.length;
    const nextSong = musicComponent!.folderContents.files[indexOfNextSong];
    musicComponent!.onSelectPlayableFile(nextSong);
  }

  /**
   * Starts playing the previous file in the list (wrapping around to the last file).
   */
  playPreviousFile() {
    const fileCount = this.folderContents.files.length;
    const indexOfCurrentSong = this.getIndex(this.currentSongName, this.folderContents.files);
    const indexOfPreviousSong = (indexOfCurrentSong <= 0) ? fileCount - 1 : indexOfCurrentSong - 1;
    this.onSelectPlayableFile(this.folderContents.files[indexOfPreviousSong]);
  }

  /**
   * @param containedElement 
   * @param container 
   * @returns The index of containedElement in container; -1 if containedElement is not contained in container.
   */
  getIndex(containedElement: string, container: string[]) {
    return container.findIndex((elem) => elem === containedElement);
  }

  /**
   * @param fileName 
   * @returns 'bold' if fileName is the currentSongName; 'normal' otherwise.
   */
  getFontWeight(fileName: string) {
    if (fileName === this.currentSongName) {
      return 'bold';
    } else {
      return 'normal';
    }
  }

  /**
   * Goes back to the parent directory.
   */
  onClickBackButton() {
    const indexSlash = this.relativeDirectory().lastIndexOf('/');
    if (indexSlash < 0 || indexSlash >= this.relativeDirectory().length) {
      console.log('malformed relativeDirectory (no / found): ' + this.relativeDirectory());
      return;
    }
    
    this.stopPlayback();
    this.currentSongName = '';
    this.musicControlService.setCurrentSongName(this.currentSongName);

    this.relativeDirectory.set(this.relativeDirectory().substring(0, indexSlash));
    this.enterActionDeferred = 'BACK';
  }

  /**
   * @returns The grid template areas for the main container, possibly omitting the album and footer rows.
   */
  getContainerGridTemplateAreas() {
    if (this.albumName === '') {
      // root directory shown => bo album, no playback
      return '"header" "list" "footer"';
    } else {
      if (this.viewMode === ViewMode.VIEW_MODE_PLAYBACK) {
        return '"header" "album" "list" "footer"'; // display all
      } else {
        return '"header" "album" "list"'; // omit footer in folder view mode
      }
    }
  }

  /**
   * @returns The grid template rows for the main container, possibly omitting the album and footer rows.
   */
  getContainerGridTemplateRows() {
    if (this.albumName === '') {
      // root directory shown => no album, no playback
      return '3.5em auto';
    } else {
      if (this.viewMode === ViewMode.VIEW_MODE_PLAYBACK) {
        return '3.5em 3.5em auto 3.5em'; // display all
      } else {
        return '3.5em 3.5em auto'; // omit footer in folder view mode
      }
    }
  }
}
