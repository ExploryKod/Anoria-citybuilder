import { CategoryScale, Chart, Filler, LinearScale, LineController, LineElement, PointElement, Tooltip } from 'chart.js';
import { TimeManager } from '../../../shared/time/TimeManager.js';
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';

/**
 * The trade balance month by month as one line (Chart.js): green above zero, red below. What was sold and bought is told in the bubble and in the table under it.
 * This module is loaded when the trade tab is shown, so the library weighs nothing before.
 */

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Filler, Tooltip);

const SURPLUS = '#16a34a';
const DEFICIT = '#dc2626';
const signColor = (amount) => (amount < 0 ? DEFICIT : SURPLUS);
const shortMonth = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' });

let chart = null;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} params
 * @param {Array<{ monthIndex: number, exports: number, imports: number, currentBalance: number }>} params.months the year's months
 * @param {number} params.lastMonth the last month that has happened: the later ones are left empty, they are not zeros
 * @param {number | null} params.shownMonth the month the tab shows, or null for the whole year
 * @param {(monthIndex: number) => void} params.onMonth a month was chosen on the graph
 */
export function drawTradeChart(canvas, { months, lastMonth, shownMonth, onMonth }) {
  chart?.destroy();
  const balances = months.map((month) => (month.monthIndex > lastMonth ? null : month.currentBalance));

  chart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: months.map((month) => shortMonth.format(Date.UTC(2000, month.monthIndex, 1))),
      datasets: [
        {
          data: balances,
          borderWidth: 3,
          borderColor: SURPLUS,
          segment: { borderColor: (segment) => signColor(segment.p1.parsed.y) },
          fill: { target: 'origin', above: 'rgba(22, 163, 74, 0.12)', below: 'rgba(220, 38, 38, 0.12)' },
          // The shown month is the big point.
          pointRadius: months.map((month) => (month.monthIndex === shownMonth ? 8 : 4)),
          pointHoverRadius: 8,
          pointBackgroundColor: balances.map((value) => signColor(value)),
          pointBorderColor: '#fff',
          pointBorderWidth: 2,
          clip: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      layout: { padding: { top: 8, right: 8 } },
      interaction: { mode: 'index', intersect: false },
      onClick: (event, _elements, instance) => {
        const [hit] = instance.getElementsAtEventForMode(event, 'index', { intersect: false }, true);
        if (hit && months[hit.index].monthIndex <= lastMonth) onMonth(months[hit.index].monthIndex);
      },
      scales: {
        x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 8 } },
        y: {
          beginAtZero: true,
          border: { display: false },
          ticks: { maxTicksLimit: 5, callback: (value) => formatEuro(value) },
          grid: { color: (line) => (line.tick.value === 0 ? 'rgba(0, 0, 0, 0.4)' : 'rgba(0, 0, 0, 0.06)') },
        },
      },
      plugins: {
        tooltip: {
          displayColors: false,
          callbacks: {
            title: ([item]) => TimeManager.MONTHS[months[item.dataIndex].monthIndex],
            label: (item) => `Solde : ${formatEuro(item.parsed.y)}`,
            afterLabel: (item) => [`Exportations : ${formatEuro(months[item.dataIndex].exports)}`, `Importations : ${formatEuro(months[item.dataIndex].imports)}`],
          },
        },
      },
    },
  });
}
