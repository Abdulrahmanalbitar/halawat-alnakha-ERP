/** What a person calls his device, from what the browser says about itself. */
export function deviceName(agent: string) {
  const on = /iPhone/.test(agent)
      ? 'iPhone'
      : /iPad/.test(agent)
        ? 'iPad'
        : /Android/.test(agent)
          ? 'جوال Android'
          : /Windows/.test(agent)
            ? 'كمبيوتر Windows'
            : /Mac OS/.test(agent)
              ? 'Mac'
              : /Linux/.test(agent)
                ? 'Linux'
                : 'جهاز غير معروف',
    [, by] =
      [
        [/Edg/, 'Edge'],
        [/SamsungBrowser/, 'متصفح سامسونج'],
        [/OPR/, 'Opera'],
        [/Firefox|FxiOS/, 'Firefox'],
        [/Chrome|CriOS/, 'Chrome'],
        [/Safari/, 'Safari'],
      ].find(([k]) => (k as RegExp).test(agent)) ?? [];
  return by ? `${on} · ${by}` : on;
}
