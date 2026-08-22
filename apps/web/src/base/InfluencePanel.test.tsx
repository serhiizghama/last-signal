import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from '@last-signal/game-core';

import militaryRu from '../i18n/locales/ru/military.json';
import { InfluencePanel } from './InfluencePanel';

// `InfluencePanel` takes everything it needs as props (no query of its own), so — unlike
// `UnitsScreen.test.tsx`/`BaseScreen.test.tsx` — this renders the component directly rather
// than through the full `Onboarding` chain, the same "no QueryClientProvider needed" shortcut
// `IncomingPanel.test.tsx` would take if that component didn't own a query itself.

const FIRST_THRESHOLD = DEFAULT_CONFIG.influence.settlementThresholds[0];
if (FIRST_THRESHOLD === undefined) {
  throw new Error('DEFAULT_CONFIG.influence.settlementThresholds is empty');
}
const { settlersRequired } = DEFAULT_CONFIG.settle;
const { maxSettlements } = DEFAULT_CONFIG.influence;

describe('InfluencePanel — the settle affordance (§13/§17, M3e.6)', () => {
  it('shows the found-settlement button once both gates are satisfied, and it arms the settle flow on click', () => {
    const onFound = vi.fn();
    render(
      <InfluencePanel
        totalInfluence={FIRST_THRESHOLD}
        settlementCount={1}
        settlersAtHome={settlersRequired}
        onFound={onFound}
      />,
    );

    const button = screen.getByText(militaryRu.settle.foundAction);
    expect(button).toBeInTheDocument();
    fireEvent.click(button);
    expect(onFound).toHaveBeenCalledTimes(1);
  });

  it('blocks with "not enough Influence" when the account has not reached the next threshold, naming the current value and the threshold', () => {
    const belowThreshold = FIRST_THRESHOLD - 1;
    render(
      <InfluencePanel
        totalInfluence={belowThreshold}
        settlementCount={1}
        settlersAtHome={settlersRequired}
        onFound={() => {}}
      />,
    );

    expect(screen.queryByText(militaryRu.settle.foundAction)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        militaryRu.settle.blockedInfluence
          .replace('{{current}}', String(belowThreshold))
          .replace('{{threshold}}', String(FIRST_THRESHOLD)),
      ),
    ).toBeInTheDocument();
  });

  it('blocks with "fewer than 3 Settlers" when Influence is satisfied but the settlement has too few Settlers at home', () => {
    const tooFewSettlers = settlersRequired - 1;
    render(
      <InfluencePanel
        totalInfluence={FIRST_THRESHOLD}
        settlementCount={1}
        settlersAtHome={tooFewSettlers}
        onFound={() => {}}
      />,
    );

    expect(screen.queryByText(militaryRu.settle.foundAction)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        militaryRu.settle.blockedSettlers
          .replace('{{required}}', String(settlersRequired))
          .replace('{{available}}', String(tooFewSettlers)),
      ),
    ).toBeInTheDocument();
  });

  it('blocks with "settlement cap reached" once the account already owns the maximum, regardless of Influence or Settlers', () => {
    render(
      <InfluencePanel
        totalInfluence={FIRST_THRESHOLD * 10}
        settlementCount={maxSettlements}
        settlersAtHome={settlersRequired}
        onFound={() => {}}
      />,
    );

    expect(screen.queryByText(militaryRu.settle.foundAction)).not.toBeInTheDocument();
    expect(screen.getByText(militaryRu.settle.blockedCap)).toBeInTheDocument();
  });
});
