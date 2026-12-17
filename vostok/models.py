"""Контракты JSON-запросов. Клиент не задаёт владельца, роль или сумму оплаты."""
from decimal import Decimal
from typing import Literal
import re
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

class Payload(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)

class Credentials(Payload):
    email: str = Field(min_length=5,max_length=254)
    password: str = Field(min_length=10,max_length=128)
    @field_validator('email')
    @classmethod
    def email_format(cls,v):
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',v):
            raise ValueError('Укажите корректный адрес электронной почты')
        return v.lower()

class Registration(Credentials):
    name: str = Field(min_length=2,max_length=100)

class CartItem(Payload):
    product_id: int = Field(gt=0,strict=True)
    quantity: Decimal = Field(gt=0,le=100000,max_digits=9,decimal_places=3)

class OrderInput(Payload):
    name: str = Field(min_length=2,max_length=100)
    phone: str = Field(min_length=10,max_length=25)
    organization: str = Field(default='',max_length=150)
    delivery: Literal['pickup','delivery']
    address: str = Field(default='',max_length=250)
    comment: str = Field(default='',max_length=1500)
    consent: Literal[True]
    submission_key: str = Field(min_length=8,max_length=80,pattern=r'^[a-zA-Z0-9-]+$')
    @field_validator('phone')
    @classmethod
    def phone_format(cls,v):
        digits=re.sub(r'\D','',v)
        if len(digits)!=11 or digits[0] not in '78':
            raise ValueError('Введите российский номер из 11 цифр, начиная с +7 или 8')
        return '+7'+digits[1:]
    @model_validator(mode='after')
    def delivery_address(self):
        if self.delivery=='delivery' and len(self.address)<5:
            raise ValueError('Для доставки укажите адрес')
        return self

class QuoteLine(Payload):
    product_id: int = Field(gt=0,strict=True)
    unit_price_kopeks: int = Field(gt=0,le=1000000000,strict=True)

class Quote(Payload):
    items: list[QuoteLine] = Field(min_length=1,max_length=100)

class PaymentInput(Payload):
    idempotency_key: str = Field(min_length=8,max_length=80,pattern=r'^[a-zA-Z0-9-]+$')

class Simulation(Payload):
    result: Literal['succeeded','failed']

class StatusInput(Payload):
    status: Literal['processing','completed']

class ProductInput(Payload):
    slug: str = Field(pattern=r'^[a-z0-9-]{2,40}$')
    name: str = Field(min_length=2,max_length=100)
    category: Literal['Строительство','Благоустройство']
    description: str = Field(min_length=10,max_length=500)
    unit: Literal['шт','м²']
    active: bool = True
