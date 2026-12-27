// Developer option (Settings, Developer): games on this device deal nearly sorted racks, so a round ends in a few turns.
import { prefs } from './prefs.ts';
import type { Round } from './rules.ts';

/** With the option on, each rack is sorted and two neighbouring cards are swapped. Changes the round it gets. */
export function devSort(round: Round): Round {
  if (!prefs.value.dev || !prefs.value.devSorted) return round;
  for (const uid of round.players) {
    const rack = [...round.racks[uid]!].sort((a, b) => a - b);
    const i = Math.floor(Math.random() * (rack.length - 1));
    [rack[i], rack[i + 1]] = [rack[i + 1]!, rack[i]!];
    round.racks[uid] = rack;
  }
  return round;
}
