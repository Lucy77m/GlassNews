'use strict'
// Opt-in host fixture runner only. Nothing here is imported by application code.
// An explicit temporary listener owns the sole address/port this process may dial.
const net = require('node:net')
const tls = require('node:tls')
const dgram = require('node:dgram')
const dns = require('node:dns')
const { appendFileSync } = require('node:fs')
const host = '127.0.0.1'
let permit

// The fixture acquires its explicit permission through the same CJS instance
// as the Node preload, independent of Vitest's module realm.
module.exports = {
  begin(server) {
    if (permit) blocked('extra listener')
    permit = { server, port: 0, permitOneBind: true }
    return permit
  },
  end(active) {
    if (active !== permit) blocked('wrong listener')
    permit = undefined
  },
}

function blocked(op) {
  if (process.env.A5_NETWORK_GUARD_LOG) appendFileSync(process.env.A5_NETWORK_GUARD_LOG, 'Blocked '+(typeof op==='string'?op:'network operation')+'.\n')
  throw Error('W5 host fixture network boundary')
}

function check(target) {
  const t = Array.isArray(target) ? target[0] : target
  if (!t || typeof t !== 'object' || (t.host ?? t.hostname) !== host || !permit?.port ||
    Number(t.port) !== permit.port || t.path) blocked('connection outside fixture port')
}

const listen = net.Server.prototype.listen
net.Server.prototype.listen = function(target, ...rest) {
  if (!permit?.permitOneBind || permit.server !== this || target?.host !== host || target?.port !== 0 || target.path) return blocked('listen outside fixture')
  permit.permitOneBind = false
  return listen.call(this, target, ...rest)
}
const connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function(target, ...rest) {
  check(target)
  return connect.call(this, target, ...rest)
}
const tlsConnect = tls.connect
tls.connect = function(target, ...rest) {
  check(target)
  return tlsConnect.call(this, target, ...rest)
}
const lookup = dns.lookup
dns.lookup = function(hostname, ...rest) {
  // Node may normalize even a numeric bind address through the lookup API.
  // The original lookup handles this IPv4 literal without DNS.
  if (hostname !== host || !permit) return blocked('non-literal DNS operation')
  return lookup.call(this,hostname,...rest)
}
for (const fn of ['resolve','resolve4','resolve6']) {
  dns[fn] = () => blocked('DNS outside fixture')
  if (dns.promises?.[fn]) dns.promises[fn] = () => blocked('DNS outside fixture')
}
dgram.createSocket = () => blocked('UDP outside fixture')
globalThis.fetch = async () => blocked('generic fetch outside fixture')
