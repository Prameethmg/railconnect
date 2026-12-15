import { expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { websiteBookings, websiteTicketImage } from './websiteTickets.ts'

test('paid website ticket goes to its originating WhatsApp chat once with the issued QR', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'railconnect-wa-'))
  const path = join(folder, 'test.db')
  function website(code: string, wa = '') {
    const result = Bun.spawnSync(['node', '--import', 'tsx', '--input-type=module', '-e', code], {
      cwd: join(import.meta.dir, '../..'),
      env: { ...process.env, DATABASE_PATH: path, PAYMENT_PROVIDER:'mock', PAYMENT_DEMO_MODE:'true', WA_TEST: wa },
    })
    if(result.exitCode) throw Error(result.stderr.toString())
    return result.stdout.toString().trim().split('\n').at(-1)
  }
  website("import {seedDemoData} from './server/db/seedDemo.ts';seedDemoData()")
  const db = new Database(path)
  try {
    const sent: string[] = []
    const worker = websiteBookings(db, async row => {
      const png = await websiteTicketImage(row)
      expect(png.length).toBeGreaterThan(1000)
      sent.push([row.recipient,row.language,row.qr].join('/'))
    })
    const url = new URL(worker.link('test-recipient','en'))
    const wa = new URLSearchParams(url.hash.slice(1)).get('wa')!
    expect(url.href).not.toContain('test-recipient')
    const id = website(`
      import { generateStationQrTokens } from './server/services/stationQrService.ts'
      import { createStationQrBookingSession, createLocationBookingSession } from './server/services/integrationService.ts'
      import { createBookingIntent } from './server/services/bookingService.ts'
      import { createPaymentOrder, simulateMockPaymentAction } from './server/services/paymentService.ts'
      import { getAuthorizedTicket } from './server/services/ticketService.ts'
      import assert from 'node:assert/strict'
      const qr=generateStationQrTokens('NDLS').qrCodes[0].token
      const session=()=>createStationQrBookingSession(qr).sessionToken
      const bengaluru=()=>({latitude:12.9716,longitude:77.5946,accuracy:84,timestamp:Date.now()})
      const token=(await createLocationBookingSession(bengaluru())).sessionToken
      const request={sourceId:'NDLS',destinationId:'NZM',journeyDate:'2026-12-15',adultCount:1,childCount:0}
      const book=createBookingIntent(request,token,process.env.WA_TEST,'kn')
      assert.throws(()=>createBookingIntent(request,session(),process.env.WA_TEST,'kn'), /expired/)
      const order=await createPaymentOrder(book.bookingId,token)
      const result=await simulateMockPaymentAction(order.paymentId,token,'success',bengaluru())
      assert.ok(getAuthorizedTicket(result.ticketId,token).notification.whatsapp)
      console.log(result.ticketId)
    `,wa)
    await Promise.all([worker.processOne(),worker.processOne()])
    await worker.processOne()
    expect(sent).toEqual(['test-recipient/kn/DEMO-'+id])
  } finally {
    db.close()
    rmSync(folder,{recursive:true,force:true})
  }
},20000)
