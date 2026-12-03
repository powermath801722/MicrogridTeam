import { BANNERS } from '../content/ui.js';
import { SCREENING_BANNER, SYNTHETIC_NOTE } from '../content/disclaimers.js';

export const MODELLED_TIER_TEXT = 'Modelled (public or simulated data), a screening estimate.';

// Load-data tier banner (REQ-ENG-04 AC1, REQ-DAT-03): synthetic and non-L1/L2 data are screening estimates.
export default function LoadTierBanner({ tier, synthetic }) {
  const screening = tier !== 'L1' && tier !== 'L2';
  return (
    <div className={`mg-banner ${screening ? 'mg-banner-warn' : 'mg-banner-ok'}`} role="status" data-tier={tier}>
      <p>
        <strong>Load data tier: {tier === 'synthetic' ? 'Synthetic' : tier === 'modelled' ? 'Modelled' : tier}.</strong>{' '}
        {tier === 'modelled' ? <>{MODELLED_TIER_TEXT} </> : null}
        {tier === 'L1' ? 'Interval data labelled by you as utility interval data (L1).' : null}
        {tier === 'L2' ? 'Interval data labelled by you as metered or sub-metered data (L2).' : null}
        {screening ? SCREENING_BANNER : null}
      </p>
      {synthetic ? (
        <p>
          <strong>{BANNERS.synthetic}</strong> {SYNTHETIC_NOTE}
        </p>
      ) : null}
    </div>
  );
}
