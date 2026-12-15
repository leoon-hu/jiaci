/** 仅在后台入口与会话校验通过后内联，避免普通 404 携带后台样式。 */
export const ADMIN_CSS = `
.adm {
  --line:var(--border);--panel:var(--card);--ink:#282622;
  --wash:color-mix(in srgb,var(--primary-soft) 24%,var(--bg));
  display:grid;grid-template-columns:208px minmax(0,1fr);min-height:100vh;background:var(--wash);
}
.adm :where(a,button,input,textarea,select,summary):focus-visible {
  outline:3px solid var(--primary);outline-offset:3px;
}
.adm-sidebar {
  position:sticky;top:0;align-self:start;height:100vh;height:100dvh;overflow-y:auto;
  display:flex;flex-direction:column;padding:24px 14px 16px;color:#fffaf4;background:var(--ink);scrollbar-width:thin;
}
.adm-brand {display:flex;align-items:center;gap:10px;color:inherit;font-size:16px;font-weight:700;padding:0 10px 22px;border-bottom:1px solid #48443f}
.adm-brand svg {flex:none}
.adm-nav {display:grid;gap:4px;padding:19px 0}
.adm-nav a,.adm-logout button {display:flex;align-items:center;gap:13px;border-radius:9px;padding:10px 14px;color:#ded9cf;font-size:14px;font-weight:550}
.adm-nav-icon {display:grid;place-items:center}
.adm-nav-icon svg {width:18px;height:18px;stroke-width:1.8}
.adm-nav a:hover,.adm-logout button:hover {background:#393631;color:white}
.adm-nav a.on {background:#51473e;color:#fff;box-shadow:inset 3px 0 0 #ff9476}
.adm-logout {margin-top:auto;border-top:1px solid #48443f;padding-top:10px}
.adm-logout button {border:0;background:transparent;cursor:pointer;width:100%;text-align:left}
.adm-logout button:disabled {opacity:.6}
.adm-main {width:100%;max-width:1480px;margin:0 auto;padding:clamp(22px,3vw,44px) clamp(18px,3vw,48px) 72px;min-width:0}
.adm-main h1 {margin:0 0 24px;font-size:clamp(24px,2.3vw,34px);font-weight:730;letter-spacing:-.045em;overflow-wrap:anywhere}
.adm-main h1 .small {font-weight:500;letter-spacing:0}
.adm-title {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:20px}
.adm-title h1 {margin:0}
.adm-title time,.adm-count {font-size:13px;color:var(--muted);font-variant-numeric:tabular-nums}
.adm-main h2 {font-size:18px;margin:30px 0 12px;letter-spacing:-.02em}
.adm-main h2 .muted {font-weight:400;font-size:13px;margin-left:9px;letter-spacing:0}
.adm-grid,.adm-cols {display:grid;gap:12px}
.adm-grid {grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr))}
.adm-cols {grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr))}
.adm-stat,.adm-box,.adm-tw {min-width:0;background:var(--panel);border:1px solid var(--line);border-radius:14px;box-shadow:0 2px 5px rgba(21,33,59,.03)}
.adm-stat {display:flex;flex-direction:column;gap:5px;padding:16px 18px;color:var(--text);overflow-wrap:anywhere}
.adm-stat-l {display:flex;align-items:center;justify-content:space-between;gap:4px;color:var(--muted);font-size:13px;font-weight:600}
.adm-stat-l span {color:var(--primary)}
.adm-stat-v {font-size:clamp(22px,2.2vw,30px);font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.04em;line-height:1.25}
.adm-stat-s,.adm-note {color:var(--muted);font-size:12px;line-height:1.6}
a.adm-stat:hover {border-color:var(--primary);background:color-mix(in srgb,var(--primary-soft) 24%,var(--panel))}
.adm-box {padding:18px 20px}
.adm-box h3 {font-size:15px;margin:0 0 12px}
.adm-box * + h3 {margin-top:22px}
.adm-box h3 a {margin-left:8px}
.adm summary {cursor:pointer;padding:8px 0 2px}
.adm-tw,.adm-table-scroll {overflow-x:auto;max-width:100%;overscroll-behavior-x:contain}
.adm-table {width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.adm-table th,.adm-table td {padding:11px 13px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
.adm-table th {color:var(--muted);font-size:12px;font-weight:650;white-space:nowrap;background:color-mix(in srgb,var(--panel) 48%,var(--bg))}
.adm-table tr:last-child td {border-bottom:0}
.adm-table tbody tr:hover {background:color-mix(in srgb,var(--primary-soft) 20%,var(--panel))}
.adm-table :is(td,th).n {text-align:right;white-space:nowrap}
.adm-table .nw {white-space:nowrap}
.adm-table td.wrap {min-width:min(180px,40vw);max-width:430px;overflow-wrap:anywhere;white-space:pre-wrap}
.adm-form {display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px;margin:0 0 14px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
.adm-form input,.adm-form select,.adm-input {font:inherit;color:var(--text);background:var(--panel);border:1px solid var(--border-strong);border-radius:8px;min-height:38px;padding:5px 10px;min-width:0;max-width:100%}
.adm-form input[type=search] {flex:1 1 175px;max-width:380px}
.adm-form .adm-count {margin-left:auto}
.adm .btn-sm {min-height:38px}
.adm-ban-form {align-items:end;background:transparent;border:0;padding:0 0 14px;border-bottom:1px solid var(--line);border-radius:0}
.adm-ban-form label {display:grid;gap:4px;min-width:0;font-size:13px;color:var(--muted)}
.adm-ban-form label:has(input) {flex:1 1 140px}
.adm-ban-form input {width:100%}
.adm-actions,.adm-pager {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.adm-pager {margin-top:14px;font-size:13px}
.adm-kv {display:grid;grid-template-columns:max-content minmax(0,1fr);gap:7px 16px;font-size:14px}
.adm-kv dt {color:var(--muted)}
.adm-kv dd {margin:0;overflow-wrap:anywhere}
.adm-pre {font:12px/1.6 ui-monospace,monospace;background:var(--bg);border-radius:8px;padding:10px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto;margin:0}
.adm-badge {display:inline-block;vertical-align:middle;padding:2px 8px;border-radius:20px;font-size:12px;font-weight:600;letter-spacing:0;background:var(--bg);color:var(--muted);white-space:nowrap}
.adm-badge.ok {background:var(--ok-soft);color:var(--ok)}
.adm-badge.warn {background:var(--warn-soft);color:var(--warn)}
.adm-badge.bad {background:var(--danger-soft);color:var(--danger)}
.adm-badge.info {background:var(--primary-soft);color:var(--primary-strong)}
.adm-notice {padding:10px 14px;border-radius:9px;background:var(--warn-soft);color:var(--text);font-size:13px;margin:0 0 14px}
.adm-note {margin:8px 0 12px}
.adm-empty {padding:18px 10px;color:var(--muted);font-size:13px;text-align:center}
.adm-table td.adm-empty {padding:24px 12px;text-align:center}
.adm-error {color:var(--danger);margin:0;font-size:13px;flex-basis:100%}
.adm-dialog {color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:24px;width:min(420px,calc(100% - 32px));box-shadow:var(--shadow-lg)}
.adm-dialog::backdrop {background:rgb(10 18 34 / .55)}
.adm-main .adm-dialog h2 {margin:0 0 10px;font-size:19px}
.adm-dialog p {margin:0 0 22px;color:var(--muted);font-size:14px;overflow-wrap:anywhere}
.adm-dialog form {display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px}
.adm-skip {position:fixed;top:8px;left:10px;z-index:10;transform:translateY(-160%);padding:10px 14px;border-radius:8px;background:var(--panel)}
.adm-skip:focus {transform:none}
.adm-nav {gap:16px}
.adm-nav-group {display:grid;gap:2px}
.adm-nav-label,.adm-identity {color:#a4b2cd;font-size:12px;padding:0 14px 5px}
.adm-identity strong {display:block;color:#edf0fa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.adm-inbox {background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:16px 20px}
.adm-trends {margin-bottom:24px}
.adm-trends-head {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 16px;margin-bottom:12px}
.adm-main .adm-trends-head h2 {margin:0}
.adm-trends-head p {margin:4px 0 0;font-size:12px;color:var(--muted)}
.adm-trend-picker {display:grid;grid-template-columns:auto auto;justify-content:space-between;align-items:center;width:190px;max-width:100%;color:var(--muted);font-size:12px}
.adm-trend-picker time {color:var(--text);font-variant-numeric:tabular-nums}
.adm-trend-picker input {grid-column:1/-1;width:100%;height:22px;margin:0;accent-color:var(--primary-strong);cursor:pointer}
.adm-trend-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.adm-trend {--curve:var(--primary-strong);min-width:0;margin:0;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px 16px 10px}
.adm-trend:is([data-metric=learners],[data-metric=ratings]) {--curve:var(--ok)}
.adm-trend[data-metric=failed] {--curve:var(--danger)}
.adm-trend figcaption {display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:15px;font-size:14px;font-weight:650}
.adm-trend figcaption strong {font-size:18px;font-variant-numeric:tabular-nums}
.adm-trend figcaption small {font-size:11px;font-weight:400;color:var(--muted)}
.adm-trend-chart {display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;font-size:11px;font-variant-numeric:tabular-nums;color:var(--muted)}
.adm-trend-scale {display:flex;flex-direction:column;justify-content:space-between;line-height:1;text-align:right;margin:-5px 0}
.adm-trend-plot {position:relative;height:68px;margin-right:3px;color:var(--curve);cursor:crosshair;touch-action:pan-y;border-block:1px solid var(--line)}
.adm-trend-plot svg {position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.adm-trend-cursor,.adm-trend-point {position:absolute;pointer-events:none}
.adm-trend-cursor {inset-block:0;border-left:1px dashed var(--border-strong)}
.adm-trend-point {width:7px;height:7px;transform:translate(-50%,-50%);border-radius:50%;background:var(--curve);box-shadow:0 0 0 2px var(--panel)}
.adm-trend-dates {grid-column:2;position:relative;height:17px}
.adm-trend-dates span,.adm-trend-dates b {position:absolute;white-space:nowrap}
.adm-trend-dates .end {right:0}
.adm-trend-dates b {transform:translateX(-50%);font-weight:600;color:var(--curve)}
.adm-main .adm-inbox h2 {margin:0 0 10px;font-size:16px}
.adm-inbox > div {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.adm-inbox a {display:flex;gap:10px;align-items:center;padding:10px 12px;background:var(--wash);border-radius:8px;color:var(--text);font-size:14px}
.adm-inbox a:hover,.adm-section-links a:hover {color:var(--primary-strong);background:var(--primary-soft)}
.adm-inbox strong {margin-left:auto;font-variant-numeric:tabular-nums}
.adm-inbox a span:last-child {color:var(--primary)}
.adm-section-links,.adm-segments {display:flex;flex-wrap:wrap;gap:4px}
.adm-section-links {margin:-8px 0 18px;gap:6px 14px}
.adm-section-links a {font-size:13px;padding:5px 0}
.adm-segments {border:1px solid var(--line);border-radius:10px;background:var(--panel);padding:3px}
.adm-segments a {color:var(--muted);font-size:13px;padding:6px 10px;border-radius:7px}
.adm-segments [aria-current] {background:var(--primary-soft);color:var(--primary-strong);font-weight:650}
.adm-record-meta {color:var(--muted);font-size:12px;overflow-wrap:anywhere;margin-top:3px}
.adm-main [id] {scroll-margin-top:16px}
@media(max-width:760px) {
  .adm-inbox {padding:12px}
  .adm-inbox > div {grid-template-columns:minmax(0,1fr);gap:4px}
  .adm-nav-label,.adm-identity {display:none}
  .adm-nav-group + .adm-nav-group {padding-top:4px;border-top:1px solid #48443f}
}
.adm-box audio {display:block;width:100%;max-width:520px}
.adm-record-fields {margin:0}
.adm-record-fields > div {display:contents}
.adm-record-fields dd {white-space:pre-wrap}
.adm-record-cell {overflow-wrap:anywhere}
.adm-record-cell:first-child {font-weight:600}
.adm-edit-fields {display:grid;gap:12px;max-width:700px}
.adm-config-detail .ed form {display:flex;align-items:start;gap:8px;flex-wrap:wrap;margin:8px 0}
.adm-config-detail .ed :is(input,textarea) {flex:1 1 220px;min-width:0}
.adm-config-detail textarea {font:inherit;color:var(--text);background:var(--panel);border:1px solid var(--line);padding:10px;border-radius:8px}
.adm-edit-fields > div {display:grid;gap:4px}
.adm-edit-fields label {font-size:13px}
.adm-edit-fields textarea {resize:vertical;min-height:96px}
.adm-edit-fields button {justify-self:start}
.adm-data-tabs {display:flex;gap:4px;flex-wrap:wrap;margin:0 0 16px;border-bottom:1px solid var(--line)}
.adm-data-tabs a {padding:8px 12px;color:var(--muted);font-size:14px}
.adm-data-tabs a[aria-current] {border-bottom:2px solid var(--primary);color:var(--primary-strong);font-weight:650}
@media(min-width:761px){
  .adm-dev .adm-sidebar {padding-bottom:52px}
}
@media(max-width:1050px){
  .adm-trend-grid {grid-template-columns:repeat(2,minmax(0,1fr))}
  .adm{grid-template-columns:166px minmax(0,1fr)}
}
@media(max-width:760px){
  .adm{grid-template-columns:65px minmax(0,1fr)}
  .adm-sidebar {padding:14px 4px max(14px,env(safe-area-inset-bottom))}
  .adm-brand {justify-content:center;padding:0 0 14px}
  .adm-brand span {display:none}
  .adm-nav {padding:10px 0;gap:2px}
  .adm-nav a {flex-direction:column;gap:2px;padding:6px 1px;font-size:11px}
  .adm-nav-icon svg {width:17px;height:17px}
  .adm-nav a.on {box-shadow:inset 2px 0 #ff9476}
  .adm-logout {margin-top:6px}
  .adm-logout button {justify-content:center;padding:9px 0;font-size:12px}
  .adm-main {padding:20px 12px 50px}
  .adm-main h1 {margin-bottom:16px}
  .adm-title h1 {margin:0}
  .adm-box {padding:14px}
}
@media(max-width:520px){
  .adm-data-tabs {gap:0}
  .adm-data-tabs a {padding:7px 5px;font-size:12px}
  .adm-list-cards :is(td[data-label="所属账号"],td[data-label="配置键"],td[data-label="原文"]) {grid-column:1/-1}
  .adm-grid {grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
  .adm-list-cards {background:transparent;border:0;box-shadow:none;overflow:visible}
  .adm-list-cards table,.adm-list-cards tbody {display:block}
  .adm-list-cards thead {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .adm-list-cards tbody {display:grid;gap:8px}
  .adm-list-cards tbody tr {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px;padding:12px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
  .adm-list-cards .adm-table td {border:0;padding:0;text-align:left;min-width:0;white-space:normal;overflow-wrap:anywhere}
  .adm-list-cards .nw {white-space:normal}
  .adm-list-cards td[data-label]::before {content:attr(data-label);display:block;font-size:11px;color:var(--muted)}
  .adm-list-cards :is(td[data-label="邮箱"],td[data-label="账号"],td[data-label="反馈内容"],td[data-label="细节"],td[data-label="操作人"],td[data-label="操作"],td.adm-empty) {grid-column:1/-1}
  .adm-list-cards td[data-label="邮箱"] {font-weight:650;border-bottom:1px solid var(--line);padding-bottom:6px}
  .adm-list-cards td[data-label="操作"] {text-align:right}
  .adm-list-cards td[data-label="操作"]::before {display:none}
  .adm-list-cards .adm-table tbody tr:hover {background:var(--panel)}
  .adm-stat {padding:11px;gap:4px}
  .adm-stat-l,.adm-stat-s {font-size:12px}
  .adm-title {gap:4px 12px}
  .adm-title time {font-size:11px}
  .adm-form .adm-count {flex-basis:100%;margin:0}
  .adm-kv {grid-template-columns:minmax(0,1fr);gap:3px}
  .adm-kv dt:not(:first-child) {margin-top:6px}
  .adm-main h2 .muted {display:block;margin:3px 0 0}
  .adm-table th,.adm-table td {padding:9px 10px}
  .adm-trend-grid {grid-template-columns:minmax(0,1fr);gap:8px}
}
`;
