import { DyanmicClock } from './dynamic-clock.js';
export class FrequencyClock extends DyanmicClock {
    get frequency() {
        return this.frequencyValue;
    }
    set frequency(frequency) {
        this.setFrequency(frequency);
    }
}
