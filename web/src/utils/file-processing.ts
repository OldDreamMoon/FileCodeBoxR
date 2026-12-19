const SMALL_FILE_HASH_LIMIT = 10 * 1024 * 1024
const LARGE_FILE_HASH_CHUNK_SIZE = 5 * 1024 * 1024

type JSZipConstructor = typeof import('jszip')
type JSZipModule = JSZipConstructor & {
  default?: JSZipConstructor
}

let jsZipLoader: Promise<JSZipConstructor> | null = null

const loadJSZip = async () => {
  jsZipLoader ??= import('jszip').then((module) => {
    const normalizedModule = module as unknown as JSZipModule
    return normalizedModule.default ?? normalizedModule
  })
  return jsZipLoader
}

const generateFallbackHash = (file: File): string => {
  const fileInfo = `${file.name}-${file.size}-${file.lastModified}`
  let hash = 0
  for (let i = 0; i < fileInfo.length; i++) {
    const char = fileInfo.charCodeAt(i)
    hash = (hash << 5) - hash + char
    hash = hash & hash
  }
  return Math.abs(hash).toString(16).padStart(64, '0')
}

const createSha256Hash = async (data: BufferSource): Promise<string> => {
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

// Resume integrity must never fall back to metadata or the sampling fingerprint.
export const canVerifyUploadChunks = () => Boolean(globalThis.crypto?.subtle)

export const calculateChunkSHA256 = async (chunk: Blob): Promise<string> => {
  if (!canVerifyUploadChunks()) {
    throw new Error('当前浏览器环境无法验证续传分片，请使用 HTTPS 后重新选择文件。')
  }
  return createSha256Hash(await chunk.arrayBuffer())
}

export type CompleteFileHashDigest = {
  fingerprint: string
  chunkSize: number
  chunkHashes: string[]
}

export const calculateCompleteFileHashWithChunks = async (
  file: File,
  signal?: AbortSignal
): Promise<CompleteFileHashDigest> => {
  if (!canVerifyUploadChunks()) {
    throw new Error('当前浏览器环境无法验证文件内容，请使用 HTTPS 后重新选择文件。')
  }
  const chunkHashes: string[] = []
  let chain = await createSha256Hash(
    new TextEncoder().encode(`filecodebox-full-v1:${file.size}:${LARGE_FILE_HASH_CHUNK_SIZE}`)
  )
  for (let start = 0; start < file.size; start += LARGE_FILE_HASH_CHUNK_SIZE) {
    if (signal?.aborted) throw new Error('上传已暂停')
    const part = await calculateChunkSHA256(file.slice(start, start + LARGE_FILE_HASH_CHUNK_SIZE))
    chunkHashes.push(part)
    chain = await createSha256Hash(new TextEncoder().encode(`${chain}:${part}`))
  }
  if (signal?.aborted) throw new Error('上传已暂停')
  return {
    fingerprint: `full-v1:${chain}`,
    chunkSize: LARGE_FILE_HASH_CHUNK_SIZE,
    chunkHashes
  }
}

// Covers every byte, with a fixed 5 MiB read buffer and a constant-size hash
// chain. This is a client resume fingerprint, not the server's whole-file hash.
export const calculateCompleteFileHash = async (
  file: File,
  signal?: AbortSignal
): Promise<string> => {
  const result = await calculateCompleteFileHashWithChunks(file, signal)
  return result.fingerprint
}

export const calculateFileHash = async (file: File): Promise<string> => {
  try {
    if (file.size <= SMALL_FILE_HASH_LIMIT) {
      const buffer = await file.arrayBuffer()
      return window.isSecureContext ? createSha256Hash(buffer) : generateFallbackHash(file)
    }

    const firstChunk = file.slice(0, LARGE_FILE_HASH_CHUNK_SIZE)
    const lastChunk = file.slice(-LARGE_FILE_HASH_CHUNK_SIZE)
    const [firstBuffer, lastBuffer] = await Promise.all([
      firstChunk.arrayBuffer(),
      lastChunk.arrayBuffer()
    ])
    const combined = new Uint8Array(firstBuffer.byteLength + lastBuffer.byteLength + 16)
    combined.set(new Uint8Array(firstBuffer), 0)
    combined.set(new Uint8Array(lastBuffer), firstBuffer.byteLength)
    const sizeBytes = new TextEncoder().encode(file.size.toString())
    combined.set(sizeBytes, firstBuffer.byteLength + lastBuffer.byteLength)

    return window.isSecureContext ? createSha256Hash(combined) : generateFallbackHash(file)
  } catch (error) {
    console.error('File hash calculation failed:', error)
    return generateFallbackHash(file)
  }
}

const deduplicateZipEntryName = (rawName: string, usedNames: Set<string>): string => {
  const baseName = rawName.trim() || 'file'
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName)
    return baseName
  }
  const dotIndex = baseName.lastIndexOf('.')
  const stem = dotIndex > 0 ? baseName.slice(0, dotIndex) : baseName
  const ext = dotIndex > 0 ? baseName.slice(dotIndex) : ''
  let counter = 1
  while (true) {
    const candidate = `${stem} (${counter})${ext}`
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate)
      return candidate
    }
    counter++
  }
}

export const packFilesAsZip = async (files: File[]): Promise<File> => {
  const JSZip = await loadJSZip()
  const zip = new JSZip()
  const usedNames = new Set<string>()
  for (const file of files) {
    zip.file(deduplicateZipEntryName(file.name, usedNames), await file.arrayBuffer())
  }
  const archiveBytes = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  })
  return new File([archiveBytes], `files_${Date.now()}.zip`, { type: 'application/zip' })
}
