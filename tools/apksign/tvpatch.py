# Rewrites one string in a binary AndroidManifest (UTF-16 pool): category.DEFAULT -> category.LEANBACK_LAUNCHER,
# so the Godot quick-export app shows on the Android TV (Shield) home screen. Usage: tvpatch.py in.apk out.apk
import struct, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
zin = zipfile.ZipFile(src)
d = zin.read('AndroidManifest.xml')
off = 8
t, h, sz = struct.unpack_from('<HHI', d, off)
cnt, sty, flags, sstart, ststart = struct.unpack_from('<IIIII', d, off + 8)
assert t == 1 and sty == 0 and not (flags & 0x100)
offs = struct.unpack_from('<%dI' % cnt, d, off + 28)
strs = []
for o in offs:
    p = off + sstart + o
    n = struct.unpack_from('<H', d, p)[0]
    strs.append(d[p + 2:p + 2 + 2 * n].decode('utf-16-le'))
i = strs.index('android.intent.category.DEFAULT')
strs[i] = 'android.intent.category.LEANBACK_LAUNCHER'
data = b''; newoffs = []
for s in strs:
    newoffs.append(len(data)); e = s.encode('utf-16-le')
    data += struct.pack('<H', len(s)) + e + b'\0\0'
while len(data) % 4: data += b'\0'
hdr = 28 + 4 * cnt
pool = struct.pack('<HHI', 1, h, hdr + len(data)) + struct.pack('<IIIII', cnt, 0, flags, hdr, 0) + struct.pack('<%dI' % cnt, *newoffs) + data
rest = d[off + sz:]
out = d[:4] + struct.pack('<I', 8 + len(pool) + len(rest)) + pool + rest
zout = zipfile.ZipFile(dst, 'w')
for info in zin.infolist():
    b = out if info.filename == 'AndroidManifest.xml' else zin.read(info.filename)
    ni = zipfile.ZipInfo(info.filename, info.date_time); ni.compress_type = info.compress_type; ni.external_attr = info.external_attr
    if info.compress_type == zipfile.ZIP_STORED:  # zipalign: stored data on 4 bytes (.so on 4096)
        need = 4096 if info.filename.endswith('.so') else 4
        pad = -(zout.fp.tell() + 30 + len(info.filename.encode()) + 6) % need
        ni.extra = struct.pack('<HHH', 0xd935, 2 + pad, need) + b'\0' * pad
    zout.writestr(ni, b)
zout.close()
print('patched string', i)
