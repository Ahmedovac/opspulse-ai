import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';

export function getPanelStyles(theme: GrafanaTheme2, accentColor: string) {
  const accent = accentColor || theme.colors.primary.main;
  const bg = theme.isDark ? '#0b1018' : theme.colors.background.canvas;
  const cardBg = theme.isDark ? '#121925' : theme.colors.background.primary;
  const elevatedBg = theme.isDark ? '#182233' : theme.colors.background.secondary;
  const border = theme.isDark ? 'rgba(148, 163, 184, 0.16)' : theme.colors.border.weak;
  const textPrimary = theme.colors.text.primary;
  const textSecondary = theme.colors.text.secondary;

  return {
    root: css`
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 14px;
      background: ${bg};
      color: ${textPrimary};
      font-family: ${theme.typography.fontFamily};
      overflow-y: auto;
      overflow-x: hidden;
      box-sizing: border-box;
    `,
    card: css`
      background: ${cardBg};
      border: 1px solid ${border};
      border-radius: 10px;
      padding: 14px 16px;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);
    `,
    sectionTitleRow: css`
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    `,
    sectionTitle: css`
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: ${textSecondary};
      margin: 0;
      display: flex;
      align-items: center;
      gap: 8px;
    `,
    accentDot: css`
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: ${accent};
      display: inline-block;
      box-shadow: 0 0 8px ${accent};
    `,
    overviewBanner: css`
      background: linear-gradient(135deg, ${cardBg} 0%, ${elevatedBg} 100%);
      border: 1px solid ${border};
      border-left: 4px solid ${accent};
      border-radius: 10px;
      padding: 14px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    `,
    kpiGrid: css`
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
      gap: 12px;
    `,
    kpiCard: css`
      background: ${cardBg};
      border: 1px solid ${border};
      border-radius: 10px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: border-color 0.15s ease, transform 0.15s ease;
      &:hover {
        border-color: ${accent};
      }
    `,
    kpiValue: css`
      font-size: 24px;
      font-weight: 700;
      line-height: 1.15;
      font-variant-numeric: tabular-nums;
      color: ${textPrimary};
    `,
    kpiLabel: css`
      font-size: 12px;
      font-weight: 600;
      color: ${textSecondary};
    `,
    kpiMeta: css`
      font-size: 11px;
      color: ${textSecondary};
      font-variant-numeric: tabular-nums;
      display: flex;
      justify-content: space-between;
      gap: 8px;
    `,
    twoColGrid: css`
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 14px;
    `,
    pill: css`
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      white-space: nowrap;
    `,
    chipButton: css`
      background: ${elevatedBg};
      color: ${textSecondary};
      border: 1px solid ${border};
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: all 0.15s ease;
      &:hover {
        color: ${textPrimary};
        border-color: ${accent};
      }
      &:focus-visible {
        outline: 2px solid ${accent};
        outline-offset: 2px;
      }
    `,
    chipButtonActive: css`
      background: rgba(56, 189, 248, 0.14);
      color: ${textPrimary};
      border-color: ${accent};
    `,
    primaryButton: css`
      background: ${accent};
      color: #06101b;
      border: none;
      border-radius: 7px;
      padding: 7px 14px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: opacity 0.15s ease;
      &:hover:not(:disabled) {
        opacity: 0.9;
      }
      &:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      &:focus-visible {
        outline: 2px solid #ffffff;
        outline-offset: 2px;
      }
    `,
    emptyBox: css`
      padding: 20px;
      text-align: center;
      border: 1px dashed ${border};
      border-radius: 8px;
      color: ${textSecondary};
      font-size: 13px;
    `,
    footer: css`
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid ${border};
      font-size: 11px;
      color: ${textSecondary};
    `,
  };
}

export function statusColors(status: string): { bg: string; text: string; border: string } {
  const s = status.toLowerCase();
  if (s === 'critical' || s === 'active') {
    return {
      bg: 'rgba(239, 68, 68, 0.16)',
      text: '#fca5a5',
      border: 'rgba(239, 68, 68, 0.45)',
    };
  }
  if (s === 'high' || s === 'warning' || s === 'degraded' || s === 'investigating') {
    return {
      bg: 'rgba(245, 158, 11, 0.16)',
      text: '#fcd34d',
      border: 'rgba(245, 158, 11, 0.45)',
    };
  }
  if (s === 'medium' || s === 'mitigated') {
    return {
      bg: 'rgba(56, 189, 248, 0.15)',
      text: '#7dd3fc',
      border: 'rgba(56, 189, 248, 0.4)',
    };
  }
  if (s === 'healthy' || s === 'normal' || s === 'resolved' || s === 'low') {
    return {
      bg: 'rgba(34, 197, 94, 0.15)',
      text: '#86efac',
      border: 'rgba(34, 197, 94, 0.4)',
    };
  }
  return {
    bg: 'rgba(148, 163, 184, 0.14)',
    text: '#cbd5e1',
    border: 'rgba(148, 163, 184, 0.35)',
  };
}
