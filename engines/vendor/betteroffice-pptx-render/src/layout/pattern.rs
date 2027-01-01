use std::collections::BTreeMap;

use ooxml_drawingml::{
    ColorValue, GeometryPathCommand as Command, ShapeFill, Theme, resolve_color_value_alpha,
    resolve_color_value_to_hex_with_theme,
};

use super::{Affine, CSS_PIXELS_PER_POINT, PxRect, fmath};
use crate::{Paint, Primitive};

struct LineFamily {
    angle_deg: f64,
    axis_period: f64,
    band_width: f64,
}

const PATTERNS: &[(&str, &[LineFamily])] = &[
    (
        "ltUpDiag",
        &[LineFamily {
            angle_deg: 135.0,
            axis_period: 4.0,
            band_width: std::f64::consts::FRAC_1_SQRT_2,
        }],
    ),
    (
        "ltDnDiag",
        &[LineFamily {
            angle_deg: 45.0,
            axis_period: 4.0,
            band_width: std::f64::consts::FRAC_1_SQRT_2,
        }],
    ),
    (
        "wdUpDiag",
        &[LineFamily {
            angle_deg: 135.0,
            axis_period: 8.0,
            band_width: 3.0 * std::f64::consts::FRAC_1_SQRT_2,
        }],
    ),
    // OPENDURU PATCH 0014: the remaining plain diagonals.
    (
        "wdDnDiag",
        &[LineFamily {
            angle_deg: 45.0,
            axis_period: 8.0,
            band_width: 3.0 * std::f64::consts::FRAC_1_SQRT_2,
        }],
    ),
    (
        "dkUpDiag",
        &[LineFamily {
            angle_deg: 135.0,
            axis_period: 4.0,
            band_width: 2.0 * std::f64::consts::FRAC_1_SQRT_2,
        }],
    ),
    (
        "dkDnDiag",
        &[LineFamily {
            angle_deg: 45.0,
            axis_period: 4.0,
            band_width: 2.0 * std::f64::consts::FRAC_1_SQRT_2,
        }],
    ),
];

/// OPENDURU PATCH 0014: how much of a pattern's 8 by 8 cell its foreground covers. A pattern we have no lines
/// for is painted as the even mix it is seen as from a distance, rather than left out.
fn coverage(preset: &str) -> f64 {
    let cells = match preset {
        "pct5" => 2,
        "pct10" | "dotGrid" | "dotDmnd" | "divot" => 4,
        "pct20" | "upDiag" | "dnDiag" | "horz" | "vert" | "dashDnDiag" | "dashUpDiag" => 8,
        "pct25" | "ltHorz" | "ltVert" | "dashHorz" | "dashVert" | "lgGrid" | "cross" | "diagCross"
        | "ltUpDiag" | "ltDnDiag" | "openDmnd" | "shingle" | "smConfetti" | "zigZag" | "horzBrick" | "diagBrick" => 16,
        "pct30" | "wave" => 20,
        "wdUpDiag" | "wdDnDiag" => 24,
        "pct40" | "lgConfetti" => 26,
        "smGrid" | "weave" => 28,
        "pct60" => 38,
        "pct70" | "trellis" => 45,
        "pct75" | "sphere" => 48,
        "pct80" => 52,
        "pct90" => 58,
        _ => 32,
    };
    f64::from(cells) / 64.0
}

fn mix(bg: &str, fg: &str, share: f64) -> Option<String> {
    let channel = |color: &str, at: usize| {
        u8::from_str_radix(color.trim_start_matches('#').get(at..at + 2)?, 16).ok()
    };
    let mut out = String::from("#");
    for at in [0, 2, 4] {
        let (bg, fg) = (f64::from(channel(bg, at)?), f64::from(channel(fg, at)?));
        out.push_str(&format!("{:02X}", (bg + (fg - bg) * share).round() as u8));
    }
    Some(out)
}

pub(super) const MAX_HATCH_COMMANDS: usize = 1 << 20;

pub(super) struct PatternPaint {
    pub(super) background: Paint,
    /// The even mix of both colours, for a shape drawn in several parts.
    pub(super) flat: Paint,
    pub(super) hatch: Option<Hatch>,
}

impl PatternPaint {
    pub(super) fn resolve(fill: Option<&ShapeFill>, theme: &Theme) -> Option<Self> {
        let pattern = fill?.pattern.as_ref()?;
        let fg = opaque_color(&pattern.fg, theme)?;
        let bg = opaque_color(&pattern.bg, theme)?;
        let flat = Paint::Solid {
            color: mix(&bg, &fg, coverage(&pattern.preset))?,
        };
        let hatch = if fg == bg {
            None
        } else {
            let Some(families) = PATTERNS.iter().find_map(|&(preset, families)| {
                (preset == pattern.preset.as_str()).then_some(families)
            }) else {
                return Some(Self {
                    background: flat.clone(),
                    flat,
                    hatch: None,
                });
            };
            Some(Hatch {
                families,
                paint: Paint::Solid { color: fg },
            })
        };
        Some(Self {
            background: Paint::Solid { color: bg },
            flat,
            hatch,
        })
    }
}

fn opaque_color(color: &ColorValue, theme: &Theme) -> Option<String> {
    if resolve_color_value_alpha(color) != 1.0 {
        return None;
    }
    if color.rgb.is_none() {
        let slot = color.theme_color.as_deref()?;
        if slot == "phClr" {
            return None;
        }
        let slot = theme.color_map.resolve(slot);
        theme.color_scheme.get(slot)?;
    }
    resolve_color_value_to_hex_with_theme(Some(color), Some(theme))
}
pub(super) fn is_closed(path: &[Command]) -> bool {
    matches!(path, [Command::Move { .. }, _, .., Command::Close])
        && path.windows(2).all(|pair| {
            matches!(pair[0], Command::Close) == matches!(pair[1], Command::Move { .. })
        })
}

pub(super) struct Hatch {
    families: &'static [LineFamily],
    paint: Paint,
}

impl Hatch {
    pub(super) fn primitive(
        &self,
        base: &Primitive,
        slide_width: f32,
        slide_height: f32,
        commands_left: &mut usize,
    ) -> Option<Primitive> {
        let Primitive::Shape {
            object_id,
            shape_id,
            name,
            x,
            y,
            w,
            h,
            path: outline,
            transform,
            ..
        } = base
        else {
            return None;
        };
        if *w <= 0.0 || *h <= 0.0 {
            return None;
        }
        let placement = Affine::for_shape(
            PxRect {
                x: *x,
                y: *y,
                w: *w,
                h: *h,
            },
            *transform,
        );
        let corners = visible_bounds(outline, placement, slide_width, slide_height)?;
        let mut path = Vec::new();
        for family in self.families {
            let (sin, cos) = fmath::sin_cos(family.angle_deg.to_radians());
            let [[along_min, along_max], [across_min, across_max]] =
                [(cos, sin), (sin, -cos)].map(|(dx, dy)| {
                    let values = corners.map(|(x, y)| x * dx + y * dy);
                    [
                        values.into_iter().fold(f64::INFINITY, f64::min),
                        values.into_iter().fold(f64::NEG_INFINITY, f64::max),
                    ]
                });
            let period = family.axis_period * sin.abs() * CSS_PIXELS_PER_POINT;
            let half_width = family.band_width * CSS_PIXELS_PER_POINT / 2.0;
            let phase = period / 2.0;
            let first = ((across_min - half_width - phase) / period).ceil() as i64;
            let last = ((across_max + half_width - phase) / period).floor() as i64;
            let count = (last - first + 1).max(0) as u64;
            if count > ((*commands_left - path.len()) / 5) as u64 {
                return None;
            }
            let point = |along: f64, across: f64| {
                placement.inverse_point(along * cos + across * sin, along * sin - across * cos)
            };
            for index in first..=last {
                let center = phase + index as f64 * period;
                let low = center - half_width;
                let high = center + half_width;
                let (x, y) = point(along_min, low);
                path.push(Command::Move { x, y });
                for (along, across) in [(along_max, low), (along_max, high), (along_min, high)] {
                    let (x, y) = point(along, across);
                    path.push(Command::Line { x, y });
                }
                path.push(Command::Close);
            }
        }
        *commands_left -= path.len();
        (!path.is_empty()).then(|| Primitive::Shape {
            object_id: *object_id,
            shape_id: shape_id.clone(),
            name: name.clone(),
            x: *x,
            y: *y,
            w: *w,
            h: *h,
            geometry: "custom".to_owned(),
            path,
            geometry_fallback: false,
            clip: Some(outline.clone()),
            even_odd: false,
            adjust_values: BTreeMap::new(),
            fill: Some(self.paint.clone()),
            stroke: None,
            shadow: None,
            transform: *transform,
        })
    }
}

fn visible_bounds(
    outline: &[Command],
    placement: Affine,
    slide_width: f32,
    slide_height: f32,
) -> Option<[(f64, f64); 4]> {
    let (mut left, mut top) = (f64::INFINITY, f64::INFINITY);
    let (mut right, mut bottom) = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    let mut include = |x, y| {
        let (x, y) = placement.point(x, y);
        left = left.min(x);
        right = right.max(x);
        top = top.min(y);
        bottom = bottom.max(y);
    };
    for command in outline {
        match *command {
            Command::Move { x, y } | Command::Line { x, y } => include(x, y),
            Command::Quad { cpx, cpy, x, y } => {
                include(cpx, cpy);
                include(x, y);
            }
            Command::Cubic {
                cp1x,
                cp1y,
                cp2x,
                cp2y,
                x,
                y,
            } => {
                include(cp1x, cp1y);
                include(cp2x, cp2y);
                include(x, y);
            }
            Command::Close => {}
        }
    }
    let left = left.max(0.0);
    let top = top.max(0.0);
    let right = right.min(f64::from(slide_width));
    let bottom = bottom.min(f64::from(slide_height));
    (left < right && top < bottom).then_some([
        (left, top),
        (right, top),
        (right, bottom),
        (left, bottom),
    ])
}
