import { Injectable } from "@angular/core";
import { Subject } from "rxjs/internal/Subject";
import { MusicPlaybackStatus, MusicStatus } from "./app-status.model";
import { MusicFolderContents, ViewMode } from "../app-music/app-music.model";
import { MusicCommand } from "./app-commands.model";

@Injectable({
    providedIn: 'root',
})
export class MusicControlService {

    private commandSubject = new Subject<MusicCommand>();
    public command$ = this.commandSubject.asObservable();
    private status? : MusicStatus;
    // While the music app is active, it provides its live playback status (e.g. the current playback position).
    private playbackStatusProvider?: () => MusicPlaybackStatus;
    // Last known playback status after the music app has been closed.
    private lastPlaybackStatus: MusicPlaybackStatus = { playing: false, current_time: 0, duration: 0, volume: 0.0 };

    setCommand(command: MusicCommand) {
        this.commandSubject.next(command);
    }

    setStatus(status: MusicStatus) {
        this.status = status;
    }

    getStatus(): MusicStatus | undefined {
        if (this.status === undefined) {
            return undefined;
        }
        const playbackStatus = this.playbackStatusProvider ? this.playbackStatusProvider() : this.lastPlaybackStatus;
        return { ...this.status, ...playbackStatus };
    }

    registerPlaybackStatusProvider(provider: () => MusicPlaybackStatus) {
        this.playbackStatusProvider = provider;
    }

    /**
     * Called when the music app is closed: keeps a snapshot of the last playback status
     * (playback is stopped then).
     */
    unregisterPlaybackStatusProvider() {
        if (this.playbackStatusProvider) {
            this.lastPlaybackStatus = { ...this.playbackStatusProvider(), playing: false };
            this.playbackStatusProvider = undefined;
        }
    }

    setViewMode(viewMode: ViewMode) {
        const viewModeString = (viewMode === ViewMode.VIEW_MODE_FOLDER) ? 'VIEW_MODE_FOLDER' : 'VIEW_MODE_PLAYBACK';
        this.updateStatus({ view_mode: viewModeString });
    }

    setAlbumName(albumName: string) {
        this.updateStatus({ album_name: albumName });
    }

    setCurrentSongName(currentSongName: string) {
        this.updateStatus({ current_song_name: currentSongName });
    }

    setFolderContents(folder: string, folderContents: MusicFolderContents) {
        this.updateStatus({
            folder,
            directories: [...folderContents.directories],
            files: [...folderContents.files],
        });
    }

    private updateStatus(changes: Partial<MusicStatus>) {
        this.status = {
            view_mode: undefined,
            album_name: undefined,
            current_song_name: undefined,
            folder: undefined,
            directories: [],
            files: [],
            playing: false,
            current_time: 0,
            duration: 0,
            volume: 0.0,
            ...this.status,
            ...changes,
        };
    }

}
