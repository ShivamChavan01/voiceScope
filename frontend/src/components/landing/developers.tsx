import './developers.css';

export function Developers({ github }: { github: string }) {
  return <section className="lp-section" id="developers"><div className="lp-wrap">{github}</div></section>;
}
