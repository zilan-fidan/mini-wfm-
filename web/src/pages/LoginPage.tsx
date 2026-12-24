import { EnvironmentFilled, LockOutlined, LoginOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input } from 'antd';
import { useState } from 'react';
import { extractErrorMessage } from '../api/http';
import { useAuth } from '../auth/AuthContext';
import BrandMark from '../components/BrandMark';
import type { LoginPayload } from '../types/auth';
import './LoginPage.css';
import LoginSceneVehicles from './LoginSceneVehicles';

// Arka plan görselindeki elektrik tellerinin izi (görselin 1182x1330 piksel koordinatlarında)
const SCENE_WIRES = [
  'M753.3 635 L758.6 633.3 L766.1 630.8 L773.3 628.3 L779.2 625.7 L784.8 623.1 L790 620.7 L794.4 618.7 L798.5 617.1 L803.3 615.7 L809.2 614.8 L815.9 614.1 L823.3 613.3 L831.8 612.3 L841.1 611 L850 609.3 L858.3 606.9 L866.1 604 L873.3 600.7 L879.4 597 L884.8 592.9 L890 589 L895.7 585 L901.2 581.2 L905 578.5 L915 576.2 L927 573.9 L939 571.8 L951 572 L963 573.6 L975 574 L987 573.6 L999 571.6 L1011 568.8 L1023 565 L1035 560.6 L1047 555.2 L1059 548.8 L1071 544.5 L1083 542.2 L1095 540 L1107 537.8 L1119 535.5 L1131 533.3 L1143 531 L1155 529.2 L1167 527.2 L1179 525.2',
  'M753.3 645 L760.3 642.9 L770.4 640 L780 636.7 L788.1 633 L795.9 629.1 L803.3 626 L810 624.5 L816.3 623.8 L823.3 623 L831.8 621.9 L841.1 620.8 L850 619.3 L858.1 617.5 L865.9 615.3 L873.3 612.7 L880.5 609.3 L887.4 605.4 L893.3 602 L898.2 599.4 L902.3 597.4 L905 596 L915 593.3 L927 591.1 L939 589 L951 588.8 L963 590.6 L975 591.8 L987 592 L999 591.6 L1011 590 L1023 587.6 L1035 584.6 L1047 581 L1059 576.4 L1071 573 L1083 571 L1095 569.1 L1107 567.2 L1119 565.3 L1131 563.4 L1143 562.7 L1155 565.4 L1167 568.6 L1179 570.8',
];

export default function LoginPage() {
  const { login } = useAuth();

  const [form] = Form.useForm<LoginPayload>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0); // aynı hata tekrar gelirse sallanma animasyonu yeniden oynasın

  // Başarılı girişte yönlendirmeyi GuestOnly yapar (gidilmek istenen adrese döner)
  const handleFinish = async (values: LoginPayload) => {
    setSubmitting(true);
    setError(null);
    try {
      await login({ username: values.username.trim(), password: values.password });
    } catch (err) {
      setError(extractErrorMessage(err)); // backend'in mesajı aynen gösterilir
      setErrorKey((k) => k + 1);
      form.setFieldValue('password', '');
      setSubmitting(false);
    }
  };

  return (
    <div className="login">
      {/* Sol: marka ve animasyon paneli */}
      <section className="login__showcase" aria-label="Mini WFM saha operasyonları">
        <div className="login-scene" aria-hidden="true">
          <svg className="login-scene__wires" viewBox="0 0 1182 1330" preserveAspectRatio="none">
            {SCENE_WIRES.map((d, i) => (
              <g key={d} className={`login-scene__wire login-scene__wire--${i + 1}`}>
                <path className="login-scene__wire-base" d={d} />
                <path className="login-scene__wire-pulse" d={d} pathLength={100} />
                <path className="login-scene__wire-pulse login-scene__wire-pulse--late" d={d} pathLength={100} />
              </g>
            ))}
          </svg>

          <div className="login-scene__route-light login-scene__route-light--upper" />
          <div className="login-scene__route-light login-scene__route-light--lower" />

          <LoginSceneVehicles />

          <div className="login-scene__pin login-scene__pin--warehouse"><EnvironmentFilled /></div>
          <div className="login-scene__pin login-scene__pin--depot"><EnvironmentFilled /></div>
          <div className="login-scene__pin login-scene__pin--transformer"><EnvironmentFilled /></div>
        </div>

        <div className="login__brand">
          <BrandMark size={44} animated />
          <span>Mini WFM</span>
        </div>

        <div className="login__pitch">
          <h1>
            Ekipleriniz, vardiyalarınız <br />
            ve iş emirleriniz <em>tek ekranda.</em>
          </h1>
          <p>Planlayın, atayın, takip edin. Saha operasyonlarınız her an kontrol altında.</p>
        </div>
      </section>

      {/* Sağ: giriş formu */}
      <section className="login__panel">
        <div className="login__card">
          <div className="login__mobile-brand">
            <BrandMark size={36} animated />
            <span>Mini WFM</span>
          </div>

          <h2 className="login__title">Tekrar hoş geldiniz</h2>
          <p className="login__subtitle">Devam etmek için hesabınızla giriş yapın.</p>

          {error && (
            <Alert
              key={errorKey}
              className="login__alert login__alert--shake"
              type="error"
              showIcon
              message={error}
            />
          )}

          <Form<LoginPayload>
            form={form}
            layout="vertical"
            requiredMark={false}
            size="large"
            onFinish={handleFinish}
            onValuesChange={() => error && setError(null)}
            disabled={submitting}
          >
            <Form.Item
              label="Kullanıcı adı"
              name="username"
              rules={[{ required: true, whitespace: true, message: 'Kullanıcı adı zorunludur' }]}
            >
              <Input
                prefix={<UserOutlined className="login__icon" />}
                placeholder="kullanici.adi"
                autoComplete="username"
                autoFocus
              />
            </Form.Item>

            <Form.Item
              label="Şifre"
              name="password"
              rules={[{ required: true, message: 'Şifre zorunludur' }]}
            >
              <Input.Password
                prefix={<LockOutlined className="login__icon" />}
                placeholder="••••••••"
                autoComplete="current-password"
              />
            </Form.Item>

            <Button
              type="primary"
              htmlType="submit"
              block
              loading={submitting}
              icon={<LoginOutlined />}
              className="login__submit"
            >
              Giriş yap
            </Button>
          </Form>

          <p className="login__footnote">
            Hesabınız yoksa sistem yöneticinizden hesap talep edin.
          </p>
        </div>
      </section>
    </div>
  );
}
