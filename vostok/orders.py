"""Оформление заявки, снимки позиций и согласование цены."""
from fastapi import HTTPException
from .db import now,audit

def cart(con,sid):
    rows=con.execute('SELECT p.*,c.quantity_milli FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.session_hash=? ORDER BY p.id',(sid,)).fetchall()
    return {'items':[{'product_id':r['id'],'name':r['name'],'slug':r['slug'],'unit':r['unit'],'active':bool(r['active']),'quantity':format(r['quantity_milli']/1000,'.3f').rstrip('0').rstrip('.')} for r in rows], 'count':len(rows)}

def owned_order(con,order_id,user,admin=False):
    o=con.execute('SELECT * FROM orders WHERE id=?',(order_id,)).fetchone()
    if not o or (not admin and o['user_id']!=user):raise HTTPException(404,'Заявка не найдена')
    return o

def order_data(con,o):
    data=dict(o);data.pop('submission_key',None);data.pop('consent',None)
    data['items']=[dict(x) for x in con.execute('SELECT product_id,name,unit,quantity_milli,unit_price_kopeks,line_total_kopeks FROM order_items WHERE order_id=? ORDER BY product_id',(o['id'],))]
    data['payments']=[dict(x) for x in con.execute('SELECT id,provider,status,amount_kopeks,created_at FROM payments WHERE order_id=? ORDER BY created_at,id',(o['id'],))]
    return data

def apply_quote(con,o,quote,actor):
    if o['status'] not in ('awaiting_quote','awaiting_payment'):
        raise HTTPException(409,'В текущем статусе цену изменить нельзя')
    if con.execute("SELECT 1 FROM payments WHERE order_id=? AND status='pending'",(o['id'],)).fetchone():
        raise HTTPException(409,'Сначала завершите текущую попытку оплаты')
    positions=con.execute('SELECT * FROM order_items WHERE order_id=?',(o['id'],)).fetchall()
    prices={x.product_id:x.unit_price_kopeks for x in quote.items}
    if len(prices)!=len(quote.items) or set(prices)!={x['product_id'] for x in positions}:
        raise HTTPException(422,'Укажите цену для каждой позиции ровно один раз')
    total=0
    for p in positions:
        value=(p['quantity_milli']*prices[p['product_id']]+500)//1000
        if value<=0:raise HTTPException(422,'Стоимость позиции должна быть не меньше одной копейки')
        total+=value
        if total>1000000000000:raise HTTPException(422,'Сумма расчёта превышает допустимый предел учебной системы')
        con.execute('UPDATE order_items SET unit_price_kopeks=?,line_total_kopeks=? WHERE order_id=? AND product_id=?',(prices[p['product_id']],value,o['id'],p['product_id']))
    con.execute("UPDATE orders SET total_kopeks=?,status='awaiting_payment',updated_at=? WHERE id=?",(total,now(),o['id']))
    audit(con,actor,o['id'],'quote_saved')
