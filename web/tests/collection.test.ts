import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { mockMethod } from './browser-env'
import { CollectionService } from '../src/services/collection'
import { uploadCollection, pendingCollections, cancelCollection } from '../src/services/collection-strategy'
import { FileService } from '../src/services/file'
import { ChunkUploadControl } from '../src/services/upload-strategy'
import { readPendingUploads, uploadScope } from '../src/utils/upload-session-storage'
import { apiBaseURL } from '../src/services/client'
import type { CollectionStatus, ChunkUploadInitResponse } from '../src/types'

test('collection saves independent credentials first and publishes only after both members', async () => {
  const control = new ChunkUploadControl()
  const files = [new File(['data'], 'same.txt'), new File(['data'], 'same.txt')]
  const completed = new Set<string>()
  let initialized: CollectionStatus
  mockMethod(CollectionService, 'init', async (record) => {
    assert.equal(pendingCollections().length, 1)
    assert.ok(record.managementToken.startsWith('m1.'))
    assert.equal(record.publicNote, 'parent\nnote')
    assert.ok(record.members.every(member => !member.publicNote))
    assert.equal(new Set([record.capability, ...record.members.map(item => item.capability)]).size, 3)
    initialized = { id: 'collection', code: '12345', state: 'uploading', expire_value: 1, expire_style: 'day',
      upload_expires_at: '2030-01-01T00:00:00Z', expired_at: null, cleanup_pending: false,
      members: record.members.map((member,i) => ({ id:i+1, position:i, upload_id:`member-${i}`, kind:'chunk', name:member.fileName, size:4, state:'uploading' })) }
    return { code:200, detail:initialized }
  })
  mockMethod(FileService, 'getChunkStatus', async (_capability, id) => ({ code:200, detail: {
    protocol_version:2, upload_id:id!, state:'uploading', file_name:'same.txt', file_size:4,
    chunk_size:4, total_chunks:1, max_parallelism:1, uploaded_chunks:[], confirmed_chunks:[], progress:0,
    idle_expires_at:'2030-01-01T00:00:00Z', absolute_expires_at:'2030-01-02T00:00:00Z', retain_until:'2030-01-09T00:00:00Z',
    cleanup_pending:false, expired_count:-1, expired_at:null
  } satisfies ChunkUploadInitResponse }))
  mockMethod(FileService, 'uploadChunk', async () => ({ code:200, detail:{chunk_hash:createHash('sha256').update('data').digest('hex')} }))
  mockMethod(FileService, 'completeChunkUpload', async (id, request) => {
    assert.equal(request.public_note, '')
    completed.add(id)
    return { code:200, detail:{code:id, name:'same.txt', upload_id:id, expired_count:-1} }
  })
  mockMethod(CollectionService, 'publish', async (record) => {
    assert.equal(record.publicNote, 'parent\nnote')
    assert.equal(completed.size,2)
    return { code:200, detail:{...initialized!, state:'ready',expired_at:'2030-01-02T00:00:00Z'} }
  })
  const result = await uploadCollection(files,{control, publicNote: 'parent\r\nnote', expireValue:1, expire_style:'day', enable_chunk:true})
  assert.equal(result.detail?.collection_id,'collection')
  assert.equal(pendingCollections().length,1, 'must retain credentials until sent history is saved')
  assert.equal(readPendingUploads(uploadScope(apiBaseURL)).length,0)
  control.acknowledge()
  assert.equal(pendingCollections().length,0)
})

test('collection cancellation does not report success if the durable state remains uploading', async () => {
  const record = { capability:'v2.'+Date.now()+'.'+'a'.repeat(64), managementToken:'m1.'+'b'.repeat(64), createdAt:Date.now(), expireValue:1, expireStyle:'day', members:[] }
  let calls=0
  mockMethod(CollectionService,'current',async (_record,cancel) => {
    calls++
    if(cancel) throw new Error('lost cancellation response')
    return {code:200,detail:{state:'uploading'} as CollectionStatus}
  })
  await assert.rejects(cancelCollection(record),/lost cancellation response/)
  assert.equal(calls,2)
})

test('collection recovery rejects a changed middle even when the ready member has the same name and size', async () => {
  const { calculateCompleteFileHash } = await import('../src/utils/file-processing')
  const original = new Uint8Array(12 * 1024 * 1024)
  const file = new File([original], 'large.bin')
  const other = new File(['data'], 'small.txt')
  const control = new ChunkUploadControl()
  control.collection = {
    capability:'v2.'+Date.now()+'.'+'c'.repeat(64), managementToken:'m1.'+'d'.repeat(64),
    createdAt:Date.now(), expireValue:1, expireStyle:'day',
    members: await Promise.all([file,other].map(async (item,i) => ({
      capability:'v2.'+Date.now()+'.'+String(i+1).repeat(64), fileName:item.name, fileSize:item.size,
      fingerprint:await calculateCompleteFileHash(item), requestedChunkSize:5*1024*1024,createdAt:Date.now(),collectionID:'collection'
    })))
  }
  let requests=0
  mockMethod(CollectionService,'current',async()=>{requests++;throw new Error('unexpected network request')})
  original[6 * 1024 * 1024] = 1
  await assert.rejects(uploadCollection([new File([original],'large.bin'),other],{
    control, expireValue:1, expire_style:'day', enable_chunk:true
  }), /集合成员内容不同/)
  assert.equal(requests,0)
  assert.ok(control.collection, 'keep the original capability after a mismatch')
})

test('collection upload hashes 5 MiB chunks once and passes AbortSignal to init/publish', async () => {
  const control = new ChunkUploadControl()
  const payloadA = new Uint8Array(6 * 1024 * 1024)
  payloadA[0] = 7
  payloadA[5 * 1024 * 1024 + 3] = 9
  const payloadB = new Uint8Array([1, 2, 3, 4])
  const fileA = new File([payloadA], 'a.bin')
  const fileB = new File([payloadB], 'b.bin')

  let bytesRead = 0
  const wrapSlice = (target: File) => {
    const rawSlice = target.slice.bind(target)
    target.slice = ((start?: number, end?: number, contentType?: string) => {
      const blob = rawSlice(start, end, contentType)
      const rawArrayBuffer = blob.arrayBuffer.bind(blob)
      blob.arrayBuffer = async () => {
        bytesRead += blob.size
        return rawArrayBuffer()
      }
      return blob
    }) as typeof target.slice
  }
  wrapSlice(fileA)
  wrapSlice(fileB)

  let initSignal: AbortSignal | undefined
  let publishSignal: AbortSignal | undefined
  let initialized: CollectionStatus
  mockMethod(CollectionService, 'init', async (record, signal) => {
    initSignal = signal
    initialized = {
      id: 'col-dedup',
      code: '54321',
      state: 'uploading',
      expire_value: 1,
      expire_style: 'day',
      upload_expires_at: '2030-01-01T00:00:00Z',
      expired_at: null,
      cleanup_pending: false,
      members: record.members.map((member, i) => ({
        id: i + 1,
        position: i,
        upload_id: `dedup-${i}`,
        kind: 'chunk',
        name: member.fileName,
        size: member.fileSize,
        state: 'uploading'
      }))
    }
    return { code: 200, detail: initialized }
  })
  mockMethod(FileService, 'getChunkStatus', async (_cap, id) => {
    const isFirst = id === 'dedup-0'
    const size = isFirst ? fileA.size : fileB.size
    return {
      code: 200,
      detail: {
        protocol_version: 2,
        upload_id: id!,
        state: 'uploading',
        file_name: isFirst ? 'a.bin' : 'b.bin',
        file_size: size,
        chunk_size: 5 * 1024 * 1024,
        total_chunks: Math.ceil(size / (5 * 1024 * 1024)),
        max_parallelism: 1,
        uploaded_chunks: [],
        confirmed_chunks: [],
        progress: 0,
        idle_expires_at: '2030-01-01T00:00:00Z',
        absolute_expires_at: '2030-01-02T00:00:00Z',
        retain_until: '2030-01-09T00:00:00Z',
        cleanup_pending: false,
        expired_count: -1,
        expired_at: null
      } satisfies ChunkUploadInitResponse
    }
  })
  mockMethod(FileService, 'uploadChunk', async (_id, _idx, chunk) => {
    const buf = Buffer.from(await chunk.arrayBuffer())
    // Undo the test mock's arrayBuffer counter for server simulation
    bytesRead -= chunk.size
    return { code: 200, detail: { chunk_hash: createHash('sha256').update(buf).digest('hex') } }
  })
  mockMethod(FileService, 'completeChunkUpload', async (id) => ({
    code: 200,
    detail: { code: id, name: 'ok', upload_id: id, expired_count: -1 }
  }))
  mockMethod(CollectionService, 'publish', async (_record, signal) => {
    publishSignal = signal
    return { code: 200, detail: { ...initialized!, state: 'ready', expired_at: '2030-01-02T00:00:00Z' } }
  })

  await uploadCollection([fileA, fileB], {
    control,
    expireValue: 1,
    expire_style: 'day',
    enable_chunk: true
  })

  // Client-side hashing should read each byte exactly once (neither member re-hashes full file nor 5 MiB chunks)
  assert.equal(bytesRead, fileA.size + fileB.size)
  assert.equal(initSignal, control.signal)
  assert.equal(publishSignal, control.signal)
  control.acknowledge()
})
