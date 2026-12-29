import { Bloom, DepthOfField, EffectComposer, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { HalfFloatType } from 'three';
import type { Tier } from './quality';

/** Acabamento de imagem. O foco cobre o tabuleiro inteiro; só o fundo do salão perde nitidez. */
export function Effects({ tier }: { tier: Tier }) {
  return (
    <EffectComposer multisampling={tier.msaa} frameBufferType={HalfFloatType} enableNormalPass={false}>
      {tier.dof ? <DepthOfField target={[0, 0, 0]} worldFocusRange={95} bokehScale={3.2} resolutionScale={0.5} /> : <></>}
      <Bloom mipmapBlur luminanceThreshold={1.25} luminanceSmoothing={0.4} intensity={0.42} radius={0.68} />
      <Vignette offset={0.28} darkness={0.52} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      {tier.msaa ? <></> : <SMAA />}
    </EffectComposer>
  );
}
