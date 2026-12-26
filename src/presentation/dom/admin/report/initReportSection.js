import { ReportSectionPresenter } from './ReportSectionPresenter.js';

/** The report is read when the player opens it (the panel on this section, or this section from another), never on a turn. @param {ConstructorParameters<typeof ReportSectionPresenter>[0]} deps */
export function initReportSection(deps) {
  const section = document.getElementById('admin-section-report');
  const panel = document.getElementById('administrator-panel');
  if (!section || !panel) return;
  const presenter = new ReportSectionPresenter(deps);

  let shown = false;
  const follow = () => {
    const now = panel.classList.contains('active') && section.classList.contains('active');
    if (now && !shown) void presenter.refresh();
    shown = now;
  };
  const observer = new MutationObserver(follow);
  observer.observe(section, { attributes: true, attributeFilter: ['class'] });
  observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
  follow();
}
