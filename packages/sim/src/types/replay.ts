import type { OperatorRosterEntry } from './campaign';
import type { RaidCommand, RaidRulesConfig, RaidState } from './raid';

export interface RaidReplayLog {
  version: number;
  seed: string;
  rulesConfig: RaidRulesConfig;
  initialStateHash: string;
  initialSquadSnapshot: OperatorRosterEntry[];
  commands: RaidCommand[];
  finalStateHash: string;
}

export interface ReplayVerificationResult {
  ok: boolean;
  expectedHash: string;
  actualHash: string;
  commandIndex?: number;
  error?: string;
  finalState?: RaidState;
}
