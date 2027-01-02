import { lookup as dnsLookup } from 'dns';
import { BlockList, isIP, type LookupFunction } from 'net';

const internal = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) internal.addSubnet(address, prefix, 'ipv4');

/** Public IPv6 addresses are the global unicast ones, without the ranges that carry an IPv4 address inside. */
const globalIpv6 = new BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');
const tunnels = new BlockList();
tunnels.addSubnet('2001::', 32, 'ipv6');
tunnels.addSubnet('2002::', 16, 'ipv6');
const mappedIpv4 = new BlockList();
mappedIpv4.addSubnet('::ffff:0:0', 96, 'ipv6');

/** Whether an IP address belongs to this computer or to a private network. Anything else than an IP counts too. */
export const isInternalAddress = (address: string): boolean => {
  const family = isIP(address);
  if (family === 4) return internal.check(address, 'ipv4');
  if (family !== 6) return true;
  // The IPv4 rules also match these.
  if (mappedIpv4.check(address, 'ipv6')) return internal.check(address, 'ipv6');
  return !globalIpv6.check(address, 'ipv6') || tunnels.check(address, 'ipv6');
};

/** A DNS lookup that fails for a name with any internal address, so what is checked is what gets connected to. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error, '');
      return;
    }
    if (!addresses.length || addresses.some(({ address }) => isInternalAddress(address))) {
      callback(new Error(`${hostname} is not a public address.`), '');
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
};
