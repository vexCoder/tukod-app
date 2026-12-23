// What of an .env file connects to other computers, found from what its
// values say, and the file written over without it. Only names ever leave
// here: a value may hold a password.
import type {EnvLoginPick} from '@tukod/infra-db';

/** A name set in the file, whether it is commented out, and what to. */
interface Setting {
  name: string;
  value: string;
  commented: boolean;
}

/** A line that sets a name, or more lines when its value is quoted over them. */
const SETTING =
  /^([ \t]*(?:#[ \t]*)?(?:export[ \t]+)?)([A-Za-z_][\w.-]*)[ \t]*(?:=|:[ \t])[ \t]*("(?:\\.|[^"\\])*"|'[^']*'|`[^`]*`|[^\r\n]*)([^\r\n]*)$/gm;

/** This computer, by the names and addresses it goes by. */
const HERE =
  /^(|localhost|.+\.localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|::1?|host\.docker\.internal)$/i;

/** Names that hold a host with nothing around it, like DB_HOST. */
const HOST_NAME =
  /(^|_)(HOST|HOSTS|HOSTNAME|SERVER|SERVERS|ADDR|ADDRESS|IP|ENDPOINT)$/i;

/** The value without its quotes, or without the comment after it. */
function bare(raw: string): string {
  const quoted = /^(["'`])([^]*)\1$/.exec(raw.trim());
  return quoted ? quoted[2]! : raw.replace(/\s#.*$/, '').trim();
}

/** The hosts of a list like `one:5432,two:5432`, without their ports. */
function hostsIn(list: string): string[] {
  return list.split(',').map(one => {
    const host = one.trim();
    const v6 = /^\[(.*)\]/.exec(host);
    if (v6) return v6[1]!;
    return host.split(':').length > 2 ? host : host.replace(/:.*$/, '');
  });
}

/** Every host the value names: in its addresses, its `Server=` parts, or as all of it. */
function hostsOf(name: string, value: string): string[] {
  const hosts: string[] = [];
  const urls = value.matchAll(/([a-z][a-z\d+.-]*):\/\/([^/?\s"']*)/gi);
  for (const [, scheme, authority] of urls) {
    if (scheme!.toLowerCase() === 'file') continue;
    hosts.push(...hostsIn(authority!.replace(/^.*@/, '')));
  }
  if (hosts.length > 0) return hosts;
  const parts = value.matchAll(
    /(?:^|[;\s])(?:server|host|hostname|data source|address|addr|network address)\s*=\s*(?:tcp:)?([^;\s,]+)/gi,
  );
  for (const [, host] of parts) hosts.push(...hostsIn(host!));
  if (hosts.length > 0) return hosts;
  const alone = /^(\[[\da-f:]+\]|[\w.-]+)(:\d+)?(,[\w.-]+(:\d+)?)*$/i.test(
    value,
  );
  if (alone && HOST_NAME.test(name)) return hostsIn(value);
  // An address with a port is one whatever it is called.
  return /^([\w-]+\.)+[\w-]+:\d+$/.test(value) ? hostsIn(value) : [];
}

/** The value with what the file sets put in for each `${NAME}` or `$NAME`. */
function filledIn(value: string, settings: readonly Setting[]): string {
  let text = value;
  // One may name another, never so deep; one that names itself ends too.
  for (let round = 0; round < 5 && text.includes('$'); round += 1) {
    text = text.replace(
      /\$(?:\{([A-Za-z_]\w*)(?::?-([^}]*))?\}|([A-Za-z_]\w*))/g,
      (
        whole,
        braced: string | undefined,
        otherwise: string | undefined,
        plain,
      ) => {
        const name = braced ?? String(plain);
        const set = settings.find(s => !s.commented && s.name === name);
        return set?.value ?? otherwise ?? whole;
      },
    );
  }
  return text;
}

function settingsOf(text: string): Setting[] {
  return [...text.matchAll(SETTING)].map(([, before, name, raw]) => ({
    name: name!,
    value: bare(raw!),
    commented: before!.includes('#'),
  }));
}

/** Whether what a name is set to connects to another computer, or may. */
export function connectsElsewhere(
  name: string,
  value: string,
  settings: readonly Setting[] = [],
): boolean {
  return hostsOf(name, filledIn(value, settings)).some(
    // A host still to be filled in could be any.
    host => !HERE.test(host),
  );
}

/** The names the file sets to something on another computer, each once. */
export function loginsIn(text: string): string[] {
  const settings = settingsOf(text);
  return [
    ...new Set(
      settings
        .filter(
          ({name, value, commented}) =>
            !commented && connectsElsewhere(name, value, settings),
        )
        .map(({name}) => name),
    ),
  ];
}

/** A value as an .env file takes it, quoted when it must be. */
function written(value: string): string {
  if (!/[\s#'"`$\\]/.test(value)) return value;
  return value.includes("'") ? `"${value}"` : `'${value}'`;
}

/**
 * The file as a task gets it: each name that connects elsewhere is left out,
 * unless it was picked to stay or has a value on this computer to go in its
 * place. The rest is as it was. One commented out is left out like the rest.
 */
export function withPicks(
  text: string,
  picks: readonly EnvLoginPick[],
): string {
  const settings = settingsOf(text);
  return text.replace(
    SETTING,
    (line: string, before: string, name: string, raw: string) => {
      if (!connectsElsewhere(name, bare(raw), settings)) return line;
      const pick = picks.find(p => p.name === name);
      if (pick?.choice === 'allow') return line;
      const commented = before.includes('#');
      if (pick?.choice === 'local' && pick.local !== null && !commented) {
        return `${before}${name}=${written(pick.local)}`;
      }
      return `# ${name} is left out by tukod: it connects to another computer`;
    },
  );
}
