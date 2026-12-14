/**
 * CalculatorNextStepPanel — the panel under a public calculator's answer that
 * offers the consultation or quote following from it (calculatorNextStep.ts).
 */
import { Link } from 'react-router';
import type { CalculatorNextStep, CalculatorNextStepLink } from './calculatorNextStep';
import '../styles/calculators.css';

interface CalculatorNextStepPanelProps {
  step: CalculatorNextStep;
  onFollow: (link: CalculatorNextStepLink) => void;
}

export function CalculatorNextStepPanel({ step, onFollow }: CalculatorNextStepPanelProps) {
  return (
    <div className="nwcl-panel nwcl-next">
      <h2 className="nwcl-panel-title">{step.title}</h2>
      <p className="nwcl-next-text">{step.text}</p>
      <div className="nwcl-next-actions">
        <Link className="nw-btn" to={step.primary.to} onClick={() => onFollow(step.primary)}>
          {step.primary.label}
        </Link>
        {step.secondary && (
          <Link
            className="nw-outline"
            to={step.secondary.to}
            onClick={() => onFollow(step.secondary!)}
          >
            {step.secondary.label}
          </Link>
        )}
      </div>
    </div>
  );
}
