import { createHash, randomUUID } from "node:crypto";

export class CustodyPipeline {
  constructor({ market, api, connectionId, ownerId, enabled = false }) {
    this.market=market;this.api=api;this.connectionId=connectionId;this.ownerId=String(ownerId||"");this.enabled=enabled===true;
  }
  async handleUpdate(update) {
    const connection=update?.business_connection;
    if(connection){
      if(connection.id!==this.connectionId||String(connection.user?.id)!==this.ownerId)return false;
      await this.market.run("INSERT INTO custody_connections VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,enabled=excluded.enabled,rights=excluded.rights,updated=excluded.updated",connection.id,this.ownerId,connection.is_enabled?1:0,JSON.stringify(connection.rights||{}),Date.now());
      if(!connection.is_enabled)return true;
    }
    const message=update?.business_message;
    if(message?.business_connection_id===this.connectionId){
      const gift=message.unique_gift||message.gift;
      if(gift?.owned_gift_id&&Number.isSafeInteger(update.update_id)){
        await this.market.run("INSERT OR IGNORE INTO custody_webhook_events VALUES (?,?,?)",update.update_id,"business_gift",Date.now());
        await this.reconcile();
        return true;
      }
    }
    return Boolean(connection);
  }
  metadata(meta){
    const preview=meta.modelPreviewFile||(!meta.modelAnimationFile&&!meta.modelVideoFile?meta.modelFile:null);
    const out={...meta};
    delete out.modelFile;delete out.modelPreviewFile;delete out.modelAnimationFile;delete out.modelVideoFile;delete out.symbolFile;
    out.modelMediaUrl=preview?"/api/v1/media/telegram/"+encodeURIComponent(preview):null;
    out.modelAnimationUrl=meta.modelAnimationFile?"/api/v1/media/telegram/"+encodeURIComponent(meta.modelAnimationFile):null;
    out.modelVideoUrl=meta.modelVideoFile?"/api/v1/media/telegram/"+encodeURIComponent(meta.modelVideoFile):null;
    return out;
  }
  async reconcile(){
    if(!this.api||!this.connectionId||!this.ownerId)throw Error("Telegram Business custody is not configured");
    const snapshot=await this.api.custody(this.connectionId,this.ownerId);
    await this.market.run("INSERT INTO custody_connections VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,enabled=excluded.enabled,rights=excluded.rights,updated=excluded.updated",this.connectionId,this.ownerId,1,JSON.stringify({transferAllowed:snapshot.transferAllowed,transferStarsAllowed:snapshot.transferStarsAllowed}),snapshot.checkedAt);
    let credited=0,pending=0,unattributed=0,conflicts=0;
    for(const item of snapshot.items){
      const sender=item.sender||null;
      await this.market.run("INSERT INTO custody_deposits VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(connection,owned_id) DO UPDATE SET sender=COALESCE(excluded.sender,custody_deposits.sender),payload=excluded.payload,updated=excluded.updated",this.connectionId,item.ownedGiftId,sender,item.slug,null,"observed",JSON.stringify(item),snapshot.checkedAt,snapshot.checkedAt);
      if(!this.enabled)continue;
      if(!sender){unattributed++;await this.market.run("UPDATE custody_deposits SET status='unattributed',updated=? WHERE connection=? AND owned_id=?",Date.now(),this.connectionId,item.ownedGiftId);continue;}
      const user=await this.market.get("SELECT id FROM users WHERE id=?",sender);
      if(!user){pending++;await this.market.run("UPDATE custody_deposits SET status='pending_user',updated=? WHERE connection=? AND owned_id=?",Date.now(),this.connectionId,item.ownedGiftId);continue;}
      const meta=await this.api.uniqueGift(item.slug);
      if(meta.slug!==item.slug||meta.number!==item.number||meta.collection!==item.collection)throw Error("Telegram unique gift identity mismatch");
      const giftId="tg_"+createHash("sha256").update(this.connectionId+":"+item.ownedGiftId).digest("hex").slice(0,40);
      const payload=this.metadata(meta);
      const result=await this.market.tx(async()=>{
        const existing=await this.market.get("SELECT gift,status,sender FROM custody_assets WHERE owned_id=?",item.ownedGiftId);
        if(existing){
          if(existing.sender!==sender||existing.gift!==giftId)throw Error("Custody ownership identity conflict");
          if(existing.status==="withdrawn")throw Error("Previously withdrawn gift reappeared in custody");
          await this.market.run("UPDATE custody_deposits SET gift=?,status='credited',updated=? WHERE connection=? AND owned_id=?",giftId,Date.now(),this.connectionId,item.ownedGiftId);
          return false;
        }
        const duplicate=await this.market.get("SELECT id FROM gifts WHERE collection=? AND number=?",meta.collection,meta.number);
        if(duplicate&&duplicate.id!==giftId){
          await this.market.run("UPDATE custody_deposits SET status='identity_conflict',updated=? WHERE connection=? AND owned_id=?",Date.now(),this.connectionId,item.ownedGiftId);
          return "conflict";
        }
        await this.market.run("INSERT INTO gifts(id,collection,number,model,backdrop,symbol,art,owner) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",giftId,meta.collection,meta.number,meta.model||"",meta.backdrop||"",meta.symbol||"","telegram",sender);
        const gift=await this.market.get("SELECT owner,collection,number FROM gifts WHERE id=?",giftId);
        if(!gift||gift.owner!==sender||gift.collection!==meta.collection||Number(gift.number)!==Number(meta.number))throw Error("Gift inventory credit conflict");
        await this.market.run("INSERT INTO gift_metadata VALUES (?,?,?) ON CONFLICT(gift) DO UPDATE SET payload=excluded.payload,checked=excluded.checked",giftId,JSON.stringify(payload),Date.now());
        await this.market.run("INSERT INTO custody_assets VALUES (?,?,?,?,?,?)",giftId,this.connectionId,item.ownedGiftId,sender,"held",Date.now());
        await this.market.run("UPDATE custody_deposits SET gift=?,status='credited',updated=? WHERE connection=? AND owned_id=?",giftId,Date.now(),this.connectionId,item.ownedGiftId);
        await this.market.notify(sender,"Коллекционный подарок поступил в «Мои подарки»: "+meta.collection+" #"+meta.number,"gift_"+giftId);
        return true;
      });
      if(result===true)credited++;else if(result==="conflict")conflicts++;
    }
    await this.finalizeWithdrawals(snapshot.items);
    return {items:snapshot.items,checkedAt:snapshot.checkedAt,credited,pending,unattributed,conflicts,automationEnabled:this.enabled,transferAllowed:snapshot.transferAllowed,transferStarsAllowed:snapshot.transferStarsAllowed};
  }
  async finalizeWithdrawals(items){
    const held=new Set(items.map(x=>x.ownedGiftId));
    const rows=await this.market.all("SELECT * FROM custody_withdrawals WHERE status IN ('submitted','uncertain')");
    for(const row of rows){
      if(held.has(row.owned_id))continue;
      await this.market.tx(async()=>{
        const fresh=await this.market.get("SELECT * FROM custody_withdrawals WHERE id=?",row.id);
        if(!fresh||fresh.status==="completed")return;
        const offers=await this.market.all("SELECT * FROM offers WHERE gift=? AND status='active'",row.gift);
        for(const offer of offers){
          await this.market.post(offer.buyer+":reserved",offer.buyer+":available",offer.price,"withdraw_offer_release",offer.id);
          await this.market.run("UPDATE offers SET status='cancelled' WHERE id=?",offer.id);
        }
        await this.market.run("UPDATE listings SET status='cancelled' WHERE gift=? AND status='active'",row.gift);
        await this.market.run("UPDATE custody_assets SET status='withdrawn',updated=? WHERE gift=? AND status='withdraw_pending'",Date.now(),row.gift);
        await this.market.run("UPDATE custody_withdrawals SET status='completed',updated=?,error=NULL WHERE id=?",Date.now(),row.id);
        await this.market.notify(row.user,"Вывод подарка в Telegram завершён","gift_"+row.gift);
      });
    }
  }
  async requestWithdrawal(user,gift,destination,idempotencyKey){
    if(!this.enabled)throw Error("Автоматический вывод подарков отключён до аудита custody");
    if(typeof idempotencyKey!=="string"||!/^[A-Za-z0-9-]{8,80}$/.test(idempotencyKey))throw Error("Нужен Idempotency-Key");
    if(!/^[1-9][0-9]{0,15}$/.test(String(destination))||!Number.isSafeInteger(Number(destination)))throw Error("Укажите числовой Telegram chat_id получателя");
    const old=await this.market.get("SELECT * FROM custody_withdrawals WHERE idempotency=?",idempotencyKey);
    if(old){if(old.user!==user||old.gift!==gift)throw Error("Idempotency-Key уже использован");return {id:old.id,status:old.status};}
    const asset=await this.market.get("SELECT * FROM custody_assets WHERE gift=? AND sender=? AND status='held'",gift,user);
    if(!asset)throw Error("Подарок не находится в подтверждённом custody-инвентаре");
    const snapshot=await this.api.custody(this.connectionId,this.ownerId);
    if(!snapshot.transferAllowed)throw Error("Telegram Business не выдал право передачи подарков");
    const item=snapshot.items.find(x=>x.ownedGiftId===asset.owned_id);
    if(!item)throw Error("Подарок отсутствует в актуальном снимке Telegram");
    const stars=Number(item.transferStars||0);
    if(stars>0&&!snapshot.transferStarsAllowed)throw Error("Для комиссии передачи не выдано право can_transfer_stars");
    const id=randomUUID();
    await this.market.tx(async()=>{
      await this.market.unlocked(gift);
      const owned=await this.market.get("SELECT id FROM gifts WHERE id=? AND owner=?",gift,user);
      if(!owned)throw Error("Владелец подарка изменился");
      const offers=await this.market.all("SELECT * FROM offers WHERE gift=? AND status='active'",gift);
      for(const offer of offers){
        await this.market.post(offer.buyer+":reserved",offer.buyer+":available",offer.price,"withdraw_offer_release",offer.id);
        await this.market.run("UPDATE offers SET status='cancelled' WHERE id=?",offer.id);
      }
      await this.market.run("UPDATE listings SET status='cancelled' WHERE gift=? AND status='active'",gift);
      await this.market.run("UPDATE custody_assets SET status='withdraw_pending',updated=? WHERE gift=? AND status='held'",Date.now(),gift);
      await this.market.run("INSERT INTO custody_withdrawals VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",id,gift,user,this.connectionId,asset.owned_id,String(destination),idempotencyKey,"requested",stars,Date.now(),Date.now(),null);
    });
    try{
      await this.api.transferGift(this.connectionId,asset.owned_id,Number(destination),stars);
      await this.market.run("UPDATE custody_withdrawals SET status='submitted',updated=? WHERE id=?",Date.now(),id);
      await this.reconcile();
    }catch(error){
      const definite=/HTTP 4\\d\\d/.test(String(error?.message||""));
      await this.market.tx(async()=>{
        await this.market.run("UPDATE custody_withdrawals SET status=?,updated=?,error=? WHERE id=?",definite?"failed":"uncertain",Date.now(),String(error?.message||"Telegram transfer error").slice(0,500),id);
        if(definite)await this.market.run("UPDATE custody_assets SET status='held',updated=? WHERE gift=? AND status='withdraw_pending'",Date.now(),gift);
      });
      throw error;
    }
    const result=await this.market.get("SELECT id,status FROM custody_withdrawals WHERE id=?",id);
    return result;
  }
}
