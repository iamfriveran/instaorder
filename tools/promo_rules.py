"""Genera las reglas de promociones de database.rules.json a partir de la misma
configuración que js/promos.js (PROMOTIONS). La prueba tests/promo_cfg.py comprueba
que ambas coincidan."""
import json, sys
Q3=["p-quesadilla-res","p-quesadilla-pollo","p-quesadilla-pastor"]
BC3=["p-burrito-clasico-res","p-burrito-clasico-pollo","p-burrito-clasico-pastor"]
BG3=["p-burrito-gratinado-res","p-burrito-gratinado-pollo","p-burrito-gratinado-pastor"]
T3=["p-taco-carne-de-res","p-taco-pollo","p-taco-al-pastor"]
COCTELES=["p-frozen-para-ninos","p-mexican-flag","p-ronchata","p-margarita-jamaiquina","p-fizzy-mango","p-mojituna-azteca",
  "p-canequila","p-mojito","p-pina-colada","p-cuba-libre","p-daiquiri","p-tequila-sunrise","p-laguna-azul","p-margarita","p-la-catrina","p-morir-sonando"]
PROMOTIONS=[
 dict(id="mon",day=1,type="unit",price=2,ids=Q3),
 dict(id="tue",day=2,type="unit",price=2,ids=BC3),
 dict(id="wed",day=3,type="unit",price=1,ids=T3),
 dict(id="thu-2quesadillas",day=4,type="combo",quantity=2,price=5,ids=Q3),
 dict(id="thu-2burritos",day=4,type="combo",quantity=2,price=5,ids=BC3),
 dict(id="thu-2gratinados",day=4,type="combo",quantity=2,price=6,ids=BG3),
 dict(id="thu-3tacos",day=4,type="combo",quantity=3,price=5,ids=T3),
 dict(id="thu-bandeja-carnal",day=4,type="unit",price=12,ids=["p-bandeja-carnal"]),
 dict(id="thu-bandejalandia",day=4,type="unit",price=9,ids=["p-bandejalandia"]),
 dict(id="fri-cantarito",day=5,type="unit",price=3,ids=["p-cantarito"]),
 dict(id="fri-cocteles",day=5,type="unit",price=3,ids=COCTELES),
 dict(id="fri-2micheladas",day=5,type="combo",quantity=2,price=5,ids=["p-michelada-pilsener"]),
]
W="((now - 18000000) % 604800000)"   # 0 = jueves 00:00 Ecuador
DAYRANGE={4:(0,1),5:(1,2),1:(4,5),2:(5,6),3:(6,7)}  # día → [inicio, fin) en días desde el jueves
def in_day(d): a,b=DAYRANGE[d]; return f"({W} >= {a*86400000} && {W} < {b*86400000})"
def one_of(expr, vals): return "(" + " || ".join(f"{expr} === '{v}'" for v in vals) + ")"

def apply(R):
    allowed=[p["id"] for p in PROMOTIONS]
    rq=R["rules"]["promotionRequests"]["$rid"]
    rq["requestedPromotionId"]={".validate": f"newData.isString() && {one_of('newData.val()', allowed)}"}
    rq["currentPromotionId"]={".validate": f"newData.isString() && (newData.val() === '' || {one_of('newData.val()', allowed)})"}
    o=R["rules"]["orders"]["$orderId"]
    REQ="newData.parent().parent().parent().child('promotionRequests/' + newData.parent().child('promotionRequestId').val())"
    o["exceptionPromotionId"]={".validate":
        f"newData.isString() && {one_of('newData.val()', allowed)} && newData.parent().child('orderType').val() !== 'THIRD_PARTY'"
        " && newData.parent().child('promotionRequestId').exists()"
        f" && {REQ}.child('status').val() === 'CONSUMED' && {REQ}.child('requestedPromotionId').val() === newData.val()"
        f" && {REQ}.child('requestedById').val() === auth.uid && {REQ}.child('tableNumber').val() === newData.parent().child('tableNumber').val()"
        f" && {REQ}.child('consumedOrderId').val() === $orderId"}
    pr=o["promotionRequestId"][".validate"]
    pr=pr.replace("newData.parent().child('appliedPromotionId').exists()","(newData.parent().child('appliedPromotionId').exists() || newData.parent().child('exceptionPromotionId').exists())")
    o["promotionRequestId"][".validate"]=pr
    # ---- líneas del pedido ----
    it=o["items"]["$i"]
    PID="newData.val()"
    ORDER="newData.parent().parent().parent()"
    PROD="newData.parent().child('productId').val()"
    today=" || ".join(f"({PID} === '{p['id']}' && {in_day(p['day'])})" for p in PROMOTIONS)
    elig=" || ".join(f"({PID} === '{p['id']}' && {one_of(PROD, p['ids'])})" for p in PROMOTIONS)
    it["promotionId"]={".validate":
        f"newData.isString() && {ORDER}.child('orderType').val() !== 'THIRD_PARTY' && ({elig})"
        f" && (({today}) || ({ORDER}.child('promotionRequestId').exists() && {PID} === {ORDER}.child('exceptionPromotionId').val()))"}
    it["promotionName"]={".validate": "newData.isString() && newData.val().length <= 120 && newData.parent().child('promotionId').exists()"}
    PP="newData.parent().child('promotionId').val()"
    unit=[p for p in PROMOTIONS if p["type"]=="unit"]; combo=[p for p in PROMOTIONS if p["type"]=="combo"]
    unit_price=" || ".join(f"({PP} === '{p['id']}' && newData.val() === {p['price']})" for p in unit)
    it["referencePrice"]={".validate": f"newData.isNumber() && (!newData.parent().child('promotionId').exists() || {unit_price})"}
    it["comboId"]={".validate": f"newData.isString() && newData.val().length <= 40 && {one_of(PP, [p['id'] for p in combo])}"}
    it["comboName"]={".validate": "newData.isString() && newData.val().length <= 120 && newData.parent().child('comboId').exists()"}
    combo_price=" || ".join(f"({PP} === '{p['id']}' && newData.val() === {p['price']})" for p in combo)
    it["comboPrice"]={".validate": f"newData.isNumber() && newData.parent().child('comboId').exists() && !newData.parent().child('referencePrice').exists() && ({combo_price})"}
    # una línea de combo debe tener comboId (los combos no llevan precio unitario)
    base_v="newData.hasChildren(['productName','quantity'])"
    NP="newData.child('promotionId').val()"
    is_combo=one_of(NP, [p['id'] for p in combo])
    it[".validate"]=base_v+f" && (!newData.child('promotionId').exists() || !{is_combo} || newData.hasChildren(['comboId','comboName','comboPrice']))"
    return R

if __name__=="__main__":
    path=sys.argv[1]; R=json.load(open(path)); apply(R); json.dump(R,open(path,"w"),indent=2,ensure_ascii=False); print("ok")
