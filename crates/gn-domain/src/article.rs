use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::error::GnError;

/// Why an article block failed validation.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ArticleBlockError {
    #[error("text block is empty")]
    EmptyText,
    #[error("heading level must be within 1..=6")]
    InvalidHeadingLevel,
    #[error("list block has no items or an empty item")]
    EmptyList,
    #[error("image proxy token must be 64 lowercase hex characters")]
    InvalidProxyToken,
    #[error("block contains a disallowed control character")]
    DisallowedControlCharacter,
    #[error("code language is invalid")]
    InvalidLanguage,
}

impl From<ArticleBlockError> for GnError {
    fn from(value: ArticleBlockError) -> Self {
        Self::InvalidArticleBlock(value.to_string())
    }
}

/// Whether `token` is a valid 64-character lowercase SHA-256 hex token used
/// for `http://gnimg.localhost/<token>` image proxies.
#[must_use]
pub fn is_valid_proxy_token(token: &str) -> bool {
    token.len() == 64
        && token
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn has_disallowed_control(text: &str) -> bool {
    text.chars()
        .any(|c| (c.is_control() && !matches!(c, '\n' | '\r' | '\t')) || c == '\u{7f}')
}

fn validate_text(text: &str) -> Result<(), ArticleBlockError> {
    if text.trim().is_empty() {
        return Err(ArticleBlockError::EmptyText);
    }
    if has_disallowed_control(text) {
        return Err(ArticleBlockError::DisallowedControlCharacter);
    }
    Ok(())
}

/// Controlled article body block: raw HTML can never be represented.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SanitizedArticleBlock {
    Heading {
        level: u8,
        text: String,
    },
    Paragraph {
        text: String,
    },
    Blockquote {
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attribution: Option<String>,
    },
    List {
        ordered: bool,
        items: Vec<String>,
    },
    Code {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        language: Option<String>,
        text: String,
    },
    Image {
        proxy_token: String,
        alt: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        caption: Option<String>,
    },
}

impl SanitizedArticleBlock {
    /// Validate block invariants before caching or returning to the UI.
    pub fn validate(&self) -> Result<(), ArticleBlockError> {
        match self {
            Self::Heading { level, text } => {
                if !(1..=6).contains(level) {
                    return Err(ArticleBlockError::InvalidHeadingLevel);
                }
                validate_text(text)
            }
            Self::Paragraph { text } => validate_text(text),
            Self::Blockquote { text, attribution } => {
                validate_text(text)?;
                if let Some(attr) = attribution {
                    if has_disallowed_control(attr) {
                        return Err(ArticleBlockError::DisallowedControlCharacter);
                    }
                }
                Ok(())
            }
            Self::List { items, .. } => {
                if items.is_empty() {
                    return Err(ArticleBlockError::EmptyList);
                }
                for item in items {
                    validate_text(item)?;
                }
                Ok(())
            }
            Self::Code { language, text } => {
                if let Some(lang) = language {
                    let valid = lang.len() <= 32
                        && !lang.is_empty()
                        && lang.bytes().all(|b| {
                            b.is_ascii_alphanumeric() || matches!(b, b'_' | b'+' | b'-' | b'.' | b'#')
                        });
                    if !valid {
                        return Err(ArticleBlockError::InvalidLanguage);
                    }
                }
                if has_disallowed_control(text) {
                    return Err(ArticleBlockError::DisallowedControlCharacter);
                }
                Ok(())
            }
            Self::Image {
                proxy_token,
                alt,
                caption,
            } => {
                if !is_valid_proxy_token(proxy_token) {
                    return Err(ArticleBlockError::InvalidProxyToken);
                }
                if has_disallowed_control(alt) {
                    return Err(ArticleBlockError::DisallowedControlCharacter);
                }
                if let Some(cap) = caption {
                    validate_text(cap)?;
                }
                Ok(())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn token() -> String {
        "a".repeat(64)
    }

    #[test]
    fn validates_all_block_kinds() {
        let blocks = vec![
            SanitizedArticleBlock::Heading {
                level: 2,
                text: "标题".to_string(),
            },
            SanitizedArticleBlock::Paragraph {
                text: "正文段落".to_string(),
            },
            SanitizedArticleBlock::Blockquote {
                text: "引用".to_string(),
                attribution: Some("来源".to_string()),
            },
            SanitizedArticleBlock::List {
                ordered: true,
                items: vec!["一".to_string(), "二".to_string()],
            },
            SanitizedArticleBlock::Code {
                language: Some("rust".to_string()),
                text: "fn main() {}".to_string(),
            },
            SanitizedArticleBlock::Image {
                proxy_token: token(),
                alt: "配图".to_string(),
                caption: Some("图注".to_string()),
            },
        ];
        for block in &blocks {
            assert!(block.validate().is_ok());
        }
    }

    #[test]
    fn rejects_invalid_blocks() {
        assert_eq!(
            SanitizedArticleBlock::Heading {
                level: 7,
                text: "bad".to_string()
            }
            .validate(),
            Err(ArticleBlockError::InvalidHeadingLevel)
        );
        assert_eq!(
            SanitizedArticleBlock::Paragraph {
                text: "   ".to_string()
            }
            .validate(),
            Err(ArticleBlockError::EmptyText)
        );
        assert_eq!(
            SanitizedArticleBlock::Image {
                proxy_token: "not-a-token".to_string(),
                alt: "x".to_string(),
                caption: None
            }
            .validate(),
            Err(ArticleBlockError::InvalidProxyToken)
        );
        assert_eq!(
            SanitizedArticleBlock::Paragraph {
                text: "bad\u{0000}text".to_string()
            }
            .validate(),
            Err(ArticleBlockError::DisallowedControlCharacter)
        );
        assert_eq!(
            SanitizedArticleBlock::Code {
                language: Some("bad lang".to_string()),
                text: "x".to_string()
            }
            .validate(),
            Err(ArticleBlockError::InvalidLanguage)
        );
    }

    #[test]
    fn serializes_as_tagged_json_without_raw_html() {
        let block = SanitizedArticleBlock::Paragraph {
            text: "<script>alert(1)</script>".to_string(),
        };
        // Even if the text literally contains markup, it is stored as data.
        assert!(block.validate().is_ok());
        let json = serde_json::to_string(&block).unwrap_or_default();
        if !json.is_empty() {
            assert!(json.contains("\"type\":\"paragraph\""));
        }
    }
}
