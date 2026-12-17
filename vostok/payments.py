"""Локальный учебный провайдер. Банковские операции не выполняются."""
import uuid
from fastapi import HTTPException
from .db import now,audit

def start_payment(con,order,key,actor):
    old=con.execute('SELECT * FROM payments WHERE order_id=? AND idempotency_key=?',(order['id'],key)).fetchone()
    if old:return dict(old)
    if order['status']!='awaiting_payment' or not order['total_kopeks']:
        raise HTTPException(409,'Оплата доступна после согласования цены')
    pending=con.execute("SELECT * FROM payments WHERE order_id=? AND status='pending'",(order['id'],)).fetchone()
    if pending:return dict(pending)
    pid=str(uuid.uuid4());stamp=now()
    con.execute("INSERT INTO payments(id,order_id,idempotency_key,provider,status,amount_kopeks,created_at,updated_at) VALUES(?,?,?,'local_sandbox','pending',?,?,?)",(pid,order['id'],key,order['total_kopeks'],stamp,stamp))
    audit(con,actor,order['id'],'sandbox_payment_created')
    return dict(con.execute('SELECT * FROM payments WHERE id=?',(pid,)).fetchone())

def simulate(con,payment,order,result,actor):
    if payment['status']==result:return dict(payment)
    if payment['status']!='pending':raise HTTPException(409,'Попытка оплаты уже завершена')
    if order['status']!='awaiting_payment' or payment['amount_kopeks']!=order['total_kopeks']:
        raise HTTPException(409,'Заказ больше не доступен для этой оплаты')
    con.execute('UPDATE payments SET status=?,updated_at=? WHERE id=?',(result,now(),payment['id']))
    if result=='succeeded':con.execute("UPDATE orders SET status='paid',updated_at=? WHERE id=?",(now(),order['id']))
    audit(con,actor,order['id'],'sandbox_payment_'+result)
    return dict(con.execute('SELECT * FROM payments WHERE id=?',(payment['id'],)).fetchone())
