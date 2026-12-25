// Decision labels are derived from the recorded audit action, not the current
// stage or the revision number. Earlier decisions therefore never change colour
// when the next revision is submitted or approved.
type Scope = 'artwork' | 'sample';
type Decision = 'Approved' | 'Rejected';

function decisionForAction(scope: Scope, action: string): Decision | null {
  if (scope === 'artwork') {
    switch (action) {
      case 'internal_review:approve':
      case 'customer_review:received_approved':
      case 'customer_review:approve':
        return 'Approved';
      case 'internal_review:correct':
      case 'customer_review:received_correction':
      case 'customer_review:correct':
      case 'sample:artwork_correction':
        return 'Rejected';
      default:
        return null;
    }
  }
  switch (action) {
    case 'approve':
      return 'Approved';
    case 'correct':
    case 'artwork_correct':
      return 'Rejected';
    default:
      return null;
  }
}

export default function ActivityDecisionBadge({ scope, action }: { scope: Scope; action: string }) {
  const decision = decisionForAction(scope, action);
  if (!decision) return null;
  const approved = decision === 'Approved';
  return (
    <span
      style={{
        display: 'inline-block',
        marginInlineStart: 7,
        padding: '2px 8px',
        border: '1px solid ' + (approved ? '#a7d9bb' : '#ffc4cb'),
        borderRadius: 999,
        background: approved ? '#eaf8ee' : '#fff0f1',
        color: approved ? '#166534' : '#b91c1c',
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1.35,
        whiteSpace: 'nowrap',
        verticalAlign: 'middle',
        textTransform: 'none',
      }}
    >
      {decision}
    </span>
  );
}
