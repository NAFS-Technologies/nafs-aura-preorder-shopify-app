use shopify_function::prelude::*;
use shopify_function::Result;

#[typegen("./schema.graphql", enums_as_str = [])]
mod schema {
    #[query("./src/run.graphql")]
    pub mod run {}
}

fn is_cash_on_delivery(name: &str) -> bool {
    matches!(
        name.trim().to_ascii_lowercase().as_str(),
        "cash on delivery (cod)" | "cash on delivery" | "cod" |
        "ক্যাশ অন ডেলিভারি" | "ক্যাশ অন ডেলিভারি (সিওডি)"
    )
}

#[shopify_function]
fn cart_payment_methods_transform_run(
    input: schema::run::Input,
) -> Result<schema::CartPaymentMethodsTransformRunResult> {
    use schema::run::input::cart::lines::Merchandise;
    let has_preorder = input.cart().lines().iter().any(|line| match line.merchandise() {
        Merchandise::ProductVariant(variant) => *variant.product().preorder(),
        _ => false,
    });
    let mut operations = Vec::new();
    if has_preorder {
        for method in input.payment_methods() {
            if is_cash_on_delivery(method.name()) {
                operations.push(schema::Operation::PaymentMethodHide(schema::PaymentMethodHideOperation {
                    payment_method_id: method.id().to_string(),
                    placements: None,
                }));
            }
        }
    }
    Ok(schema::CartPaymentMethodsTransformRunResult { operations })
}

fn main() {}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use shopify_function::run_function_with_input;

    #[test]
    fn hides_native_cod_only_when_any_merchandise_is_a_preorder() {
        for (flags, expected) in [(vec![], 0), (vec![false], 0), (vec![true], 1), (vec![false, true], 1)] {
            let lines: Vec<_> = flags.iter().map(|tagged| json!({
                "merchandise":{"__typename":"ProductVariant","product":{"preorder":tagged}}
            })).collect();
            let input = json!({"cart":{"lines":lines},"paymentMethods":[
                {"id":"cash","name":"Cash on Delivery (COD)"},{"id":"test","name":"Test payment gateway"},
                {"id":"bank","name":"Bank Deposit"}]});
            let out = run_function_with_input(cart_payment_methods_transform_run, &input.to_string()).unwrap();
            assert_eq!(out.operations.len(), expected);
            for op in out.operations {
                let schema::Operation::PaymentMethodHide(hide) = op;
                assert_eq!(hide.payment_method_id, "cash");
                assert!(hide.placements.is_none());
            }
        }
    }

    #[test]
    fn accepts_native_names_without_catching_unrelated_methods() {
        assert!(is_cash_on_delivery(" Cash on Delivery "));
        assert!(is_cash_on_delivery("ক্যাশ অন ডেলিভারি"));
        assert!(!is_cash_on_delivery("Cash deposit"));
        assert!(!is_cash_on_delivery("Credit card"));
    }
}
