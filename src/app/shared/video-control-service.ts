import { Injectable } from "@angular/core";
import { Subject } from "rxjs/internal/Subject";
import { VideoStatus } from "./app-status.model";
import { VideoCommand } from "./app-commands.model";

@Injectable({
    providedIn: 'root',
})
export class VideoControlService {

    private commandSubject = new Subject<VideoCommand>();
    public command$ = this.commandSubject.asObservable();

    // While the video app is active, it provides its live status (e.g. the current playback position).
    private statusProvider?: () => VideoStatus;
    // Last known status after the video app has been closed.
    private lastStatus?: VideoStatus;

    setCommand(command: VideoCommand) {
        this.commandSubject.next(command);
    }

    registerStatusProvider(statusProvider: () => VideoStatus) {
        this.statusProvider = statusProvider;
    }

    /**
     * Called when the video app is closed: keeps a snapshot of the last status
     * (playback is stopped then).
     */
    unregisterStatusProvider() {
        if (this.statusProvider) {
            this.lastStatus = { ...this.statusProvider(), playing: false };
            this.statusProvider = undefined;
        }
    }

    getStatus(): VideoStatus | undefined {
        return this.statusProvider ? this.statusProvider() : this.lastStatus;
    }

}
