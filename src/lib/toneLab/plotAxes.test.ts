import { expect, it } from 'vitest';
import { frequencyTicks } from './plotAxes';
it('places Hz ticks on hundreds rather than dividing changing bounds into arbitrary intervals', () => {
    expect(frequencyTicks(50, 650)).toEqual([100, 200, 300, 400, 500, 600]);
    expect(frequencyTicks(50, 400)).toEqual([100, 200, 300, 400]);
    expect(frequencyTicks(150, 350)).toEqual([200, 300]);
});
