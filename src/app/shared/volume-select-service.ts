import { Injectable } from "@angular/core";
import { Subject } from "rxjs/internal/Subject";

@Injectable({
    providedIn: 'root',
})
export class VolumeSelectService {

    private selectedRadio1VolumeSubject = new Subject<number>();
    public selectedRadio1Volume$ = this.selectedRadio1VolumeSubject.asObservable();
    private selectedRadio1Volume? : number;

    private selectedRadio2VolumeSubject = new Subject<number>();
    public selectedRadio2Volume$ = this.selectedRadio2VolumeSubject.asObservable();
    private selectedRadio2Volume? : number;

    selectVolume(radioApp: 'radio1' | 'radio2', volume: number) {
        if (radioApp ==='radio1') {
            this.selectedRadio1VolumeSubject.next(volume);
        } else {
            this.selectedRadio2VolumeSubject.next(volume);
        }
    }

    getSelectedRadio1VolumeObservable(instance: 'radio1' | 'radio2') {
        if (instance === 'radio1') {
            return this.selectedRadio1Volume$;
        } else {
            return this.selectedRadio2Volume$;
        }
    }

    setSelectedRadioVolume(instance: 'radio1' | 'radio2', volume: number) {
        if (instance === 'radio1') {
            this.setSelectedRadio1Volume(volume);
        } else {
            this.setSelectedRadio2Volume(volume);
        }
    }

    getSelectedRadioVolume(instance: 'radio1' | 'radio2') : number | undefined {
        if (instance === 'radio1') {
            return this.selectedRadio1Volume;
        } else {
            return this.selectedRadio2Volume;
        }
    }

    setSelectedRadio1Volume(volume: number) {
        this.selectedRadio1Volume = volume;
    }

    getSelectedRadio1Station() : number | undefined {
        return this.selectedRadio1Volume;
    }

    setSelectedRadio2Volume(volume: number) {
        this.selectedRadio2Volume = volume;
    }

    getSelectedRadio2Volume() : number | undefined {
        return this.selectedRadio2Volume;
    }
}